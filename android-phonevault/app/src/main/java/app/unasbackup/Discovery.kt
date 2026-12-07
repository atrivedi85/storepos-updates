package app.unasbackup

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executor
import kotlin.coroutines.resume

/** One NAS (or other file server) found on the Wi-Fi. */
data class FoundNas(val name: String, val ip: String, val announced: Boolean)

/** What the "Find my NAS" list shows. Written from background threads, read by Compose. */
class FindState {
    var items by mutableStateOf<List<FoundNas>>(emptyList())
    var running by mutableStateOf(false)
    var finished by mutableStateOf(false)
    var notWifi by mutableStateOf(false)
}

/**
 * "Find my NAS": looks for file servers on the phone's own Wi-Fi so nobody has to know an IP address.
 *  1. mDNS / DNS-SD ("_smb._tcp"): NASes that announce themselves, with their real name.
 *  2. A quick scan of the phone's own /24 for something listening on the SMB port 445.
 * Needs no location permission. Demo mode (and the demo launch extra) shows fake results and never
 * touches the network.
 */
object Discovery {
    const val GENERIC_NAME = "File server"
    private const val SMB_TYPE = "_smb._tcp"
    private const val TOTAL_MS = 7500L
    private const val CONNECT_MS = 400
    private const val PARALLEL = 64

    /** Set from the application so [HostResolver] can use NsdManager without a Context argument. */
    @Volatile var appContext: Context? = null

    /** Screenshots only: launch extra pv_find = "real" or "demo" starts the search by itself. */
    @Volatile var autoStart: String = ""

    val demoResults = listOf(
        FoundNas("UNAS-Pro (demo)", "192.168.1.20", true),
        FoundNas("DiskStation (demo)", "192.168.1.31", false),
    )

    /** Wi-Fi or Ethernet network the phone is on right now, or null (mobile data / offline). */
    private fun lanNetwork(ctx: Context): Network? {
        val cm = ctx.applicationContext.getSystemService(ConnectivityManager::class.java) ?: return null
        val net = cm.activeNetwork ?: return null
        val caps = cm.getNetworkCapabilities(net) ?: return null
        val lan = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        return net.takeIf { lan }
    }

    private fun ownIpv4(ctx: Context, net: Network): Pair<Inet4Address, Int>? {
        val cm = ctx.applicationContext.getSystemService(ConnectivityManager::class.java) ?: return null
        val la = cm.getLinkProperties(net)?.linkAddresses ?: return null
        val a = la.firstOrNull { it.address is Inet4Address && !it.address.isLoopbackAddress } ?: return null
        return (a.address as Inet4Address) to a.prefixLength
    }

    /** Runs the whole search (about 8 seconds at most) and fills [st] as results come in. */
    suspend fun run(ctx: Context, st: FindState, forceDemo: Boolean = false) {
        st.items = emptyList(); st.notWifi = false; st.finished = false; st.running = true
        try {
            if (Demo.on || forceDemo) {
                delay(1500)
                st.items = demoResults
                return
            }
            val net = lanNetwork(ctx)
            if (net == null) {
                st.notWifi = true
                return
            }
            val own = ownIpv4(ctx, net)
            val lock = Any()
            fun add(ip: String, name: String?, announced: Boolean) = synchronized(lock) {
                val cur = st.items.toMutableList()
                val i = cur.indexOfFirst { it.ip == ip }
                if (i < 0) {
                    cur += FoundNas(name ?: GENERIC_NAME, ip, announced)
                } else {
                    val o = cur[i]
                    val better = name != null && (announced || o.name == GENERIC_NAME)
                    cur[i] = FoundNas(if (better) name!! else o.name, ip, o.announced || announced)
                }
                st.items = cur.sortedWith(compareByDescending<FoundNas> { it.announced }.thenBy { ipKey(it.ip) })
            }
            fun knownName(ip: String) = synchronized(lock) { st.items.firstOrNull { it.ip == ip } }

            withTimeoutOrNull(TOTAL_MS) {
                coroutineScope {
                    launch { runCatching { mdnsBrowse(ctx) { ip, name -> add(ip, name, true) } } }
                    if (own != null && own.second >= 16) launch {
                        runCatching {
                            scanSubnet(net, own.first) { ip ->
                                add(ip, null, false)
                                // a friendlier name from reverse DNS, only when nothing announced one
                                launch {
                                    if (knownName(ip)?.announced != true) {
                                        reverseName(ip)?.let { add(ip, it, false) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } finally {
            st.running = false
            st.finished = true
        }
    }

    private fun ipKey(ip: String): Long =
        ip.split('.').fold(0L) { acc, p -> acc * 256 + (p.toLongOrNull() ?: 0) }

    /** Tries port 445 on every address of the phone's /24 (up to 64 at a time). */
    private suspend fun scanSubnet(net: Network, own: Inet4Address, onHit: suspend (String) -> Unit) = coroutineScope {
        val b = own.address
        val prefix = "${b[0].toInt() and 255}.${b[1].toInt() and 255}.${b[2].toInt() and 255}."
        val myLast = b[3].toInt() and 255
        val gate = Semaphore(PARALLEL)
        for (last in 1..254) {
            if (last == myLast) continue
            val ip = prefix + last
            launch(Dispatchers.IO) {
                val open = gate.withPermit { portOpen(net, ip) }
                if (open) onHit(ip)
            }
        }
    }

    private fun portOpen(net: Network, ip: String): Boolean = try {
        val s = runCatching { net.socketFactory.createSocket() }.getOrNull() ?: Socket()
        s.use { it.connect(InetSocketAddress(ip, 445), CONNECT_MS) }
        true
    } catch (e: Exception) {
        false
    }

    private suspend fun reverseName(ip: String): String? = coroutineScope {
        val job = async(Dispatchers.IO) {
            runCatching { InetAddress.getByName(ip).canonicalHostName }.getOrNull()
        }
        val full = withTimeoutOrNull(1500) { job.await() } ?: return@coroutineScope null
        if (full == ip || full.isBlank() || full.all { it.isDigit() || it == '.' || it == ':' }) return@coroutineScope null
        full.trimEnd('.').substringBefore('.').takeIf { it.isNotBlank() }
    }

    private fun cleanServiceName(n: String) = n.replace("\\032", " ").replace("\\ ", " ").trim()

    /**
     * Browses "_smb._tcp" and calls [found] with (IPv4, service name) for each NAS, until cancelled.
     * Holds a multicast lock meanwhile (Wi-Fi drops mDNS packets without it).
     */
    suspend fun mdnsBrowse(ctx: Context, found: (String, String) -> Unit) {
        val app = ctx.applicationContext
        val nsd = app.getSystemService(NsdManager::class.java) ?: return
        val lock = runCatching {
            app.getSystemService(WifiManager::class.java)?.createMulticastLock("phonevault-find")?.apply {
                setReferenceCounted(false); acquire()
            }
        }.getOrNull()
        val queue = kotlinx.coroutines.channels.Channel<NsdServiceInfo>(kotlinx.coroutines.channels.Channel.UNLIMITED)
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onServiceFound(info: NsdServiceInfo) { queue.trySend(info) }
            override fun onServiceLost(info: NsdServiceInfo) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) { queue.close() }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        }
        try {
            nsd.discoverServices(SMB_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
            // older Android resolves one service at a time, so do them one after another
            for (info in queue) {
                val ip = withTimeoutOrNull(3000) { resolveIpv4(nsd, info) } ?: continue
                found(ip, cleanServiceName(info.serviceName ?: ""))
            }
            awaitCancellation()
        } finally {
            runCatching { nsd.stopServiceDiscovery(listener) }
            runCatching { if (lock?.isHeld == true) lock.release() }
        }
    }

    private suspend fun resolveIpv4(nsd: NsdManager, info: NsdServiceInfo): String? =
        suspendCancellableCoroutine { cont ->
            if (Build.VERSION.SDK_INT >= 34) {
                val cb = object : NsdManager.ServiceInfoCallback {
                    override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                        if (cont.isActive) cont.resume(null)
                    }
                    override fun onServiceUpdated(si: NsdServiceInfo) {
                        val v4 = si.hostAddresses.firstOrNull { it is Inet4Address }
                        if (v4 != null && cont.isActive) {
                            cont.resume(v4.hostAddress)
                            runCatching { nsd.unregisterServiceInfoCallback(this) }
                        }
                    }
                    override fun onServiceLost() {}
                    override fun onServiceInfoCallbackUnregistered() {}
                }
                val direct = Executor { it.run() }
                nsd.registerServiceInfoCallback(info, direct, cb)
                cont.invokeOnCancellation { runCatching { nsd.unregisterServiceInfoCallback(cb) } }
            } else {
                @Suppress("DEPRECATION")
                nsd.resolveService(info, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(si: NsdServiceInfo, errorCode: Int) {
                        if (cont.isActive) cont.resume(null)
                    }
                    override fun onServiceResolved(si: NsdServiceInfo) {
                        @Suppress("DEPRECATION")
                        val a = si.host as? Inet4Address
                        if (cont.isActive) cont.resume(a?.hostAddress)
                    }
                })
            }
        }
}

/**
 * Turns the address typed in the sign-in form into something to connect to. An IP address is used
 * as it is; a name goes through normal DNS first, and a ".local" name that DNS does not know is
 * looked up with mDNS (best effort). Blocking: call it off the main thread only.
 */
object HostResolver {
    private val ipv4 = Regex("""\d{1,3}(\.\d{1,3}){3}""")

    /** The address to connect to, or null when the name cannot be found. */
    fun resolve(host: String): String? {
        val h = host.trim()
        if (h.isEmpty()) return null
        if (ipv4.matches(h) || h.contains(':')) return h
        val viaDns = runCatching {
            val all = InetAddress.getAllByName(h)
            (all.firstOrNull { it is Inet4Address } ?: all.firstOrNull())?.hostAddress
        }.getOrNull()
        if (viaDns != null) return viaDns
        if (h.endsWith(".local", ignoreCase = true)) {
            val ctx = Discovery.appContext ?: return null
            return runCatching { findByMdnsName(ctx, h.dropLast(6)) }.getOrNull()
        }
        return null
    }

    private fun findByMdnsName(ctx: Context, wanted: String): String? = runBlocking {
        val hit = CompletableDeferred<String>()
        fun same(a: String) = a.equals(wanted, true) || a.replace(' ', '-').equals(wanted, true)
        withTimeoutOrNull(3500) {
            coroutineScope {
                val j = launch { Discovery.mdnsBrowse(ctx) { ip, name -> if (same(name)) hit.complete(ip) } }
                val r = hit.await()
                j.cancel()
                r
            }
        }
    }
}

/** The "Find my NAS" button and its result list. [onPick] gets the chosen IP address. */
@Composable
fun FindNasPanel(onPick: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val st = remember { FindState() }
    var job by remember { mutableStateOf<Job?>(null) }

    fun start(demo: Boolean) {
        job?.cancel()
        job = scope.launch { Discovery.run(ctx, st, demo) }
    }
    LaunchedEffect(Unit) {
        val a = Discovery.autoStart
        if (a.isNotEmpty()) { Discovery.autoStart = ""; start(a == "demo") }
    }
    // leaving the screen stops the search (and releases the multicast lock)
    DisposableEffect(Unit) { onDispose { job?.cancel() } }

    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(
            onClick = { start(false) }, enabled = !st.running, shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(50.dp)
        ) {
            if (st.running) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                Text("  Looking for your NAS...", fontWeight = FontWeight.SemiBold)
            } else {
                Icon(Icons.Filled.Search, null, Modifier.size(20.dp))
                Text("  Find my NAS", fontWeight = FontWeight.SemiBold)
            }
        }
        if (st.notWifi) {
            Text("Connect your phone to your home Wi-Fi first (not mobile data).", Modifier.padding(horizontal = 6.dp), color = muted, style = MaterialTheme.typography.bodySmall)
        }
        if (st.items.isNotEmpty()) {
            Text("Tap your NAS to use it:", Modifier.padding(horizontal = 6.dp), color = muted, style = MaterialTheme.typography.bodySmall)
            GroupCard {
                st.items.forEachIndexed { i, n ->
                    if (i > 0) RowDivider()
                    Row(
                        Modifier.fillMaxWidth().clickable { onPick(n.ip) }.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        IconTile(Icons.Filled.Storage, if (n.announced) Green else Amber)
                        Column(Modifier.weight(1f)) {
                            Text(n.name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
                            Text(n.ip, style = MaterialTheme.typography.bodySmall, color = muted)
                        }
                        Text(
                            if (n.announced) "Announced" else "Found by scan", style = MaterialTheme.typography.labelSmall,
                            color = muted, modifier = Modifier.clip(RoundedCornerShape(8.dp))
                                .background(MaterialTheme.colorScheme.outlineVariant).padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                }
            }
        } else if (st.finished && !st.running && !st.notWifi) {
            Text(
                "No NAS found on this Wi-Fi. Check the NAS is on, and that this phone is on the same network. " +
                    "Tip: in the UniFi app open your UNAS → Overview to see its IP address. You can also type a name like UNAS-Pro.local.",
                Modifier.padding(horizontal = 6.dp), color = muted, style = MaterialTheme.typography.bodySmall
            )
        }
    }
}
