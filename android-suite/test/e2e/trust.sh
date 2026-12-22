# Runs as root on the test phone: makes trivedipos.com mean "the computer running the test" and trusts its throwaway certificate.
# Nothing in the app is changed, and nothing reaches the real website. $1 = the certificate file name (<hash>.0).
set -e
D=/data/local/tmp
printf '127.0.0.1 localhost\n::1 ip6-localhost\n10.0.2.2 trivedipos.com\n10.0.2.2 www.trivedipos.com\n' > $D/hosts
chmod 644 $D/hosts; chcon u:object_r:system_file:s0 $D/hosts
mount -o bind $D/hosts /system/etc/hosts
mkdir -p $D/ca; cp /apex/com.android.conscrypt/cacerts/* $D/ca/ 2>/dev/null || cp /system/etc/security/cacerts/* $D/ca/
cp $D/$1 $D/ca/$1
mount -t tmpfs tmpfs /system/etc/security/cacerts
cp $D/ca/* /system/etc/security/cacerts/
chown root:root /system/etc/security/cacerts/*; chmod 644 /system/etc/security/cacerts/*
chcon u:object_r:system_file:s0 /system/etc/security/cacerts/*
if [ -d /apex/com.android.conscrypt/cacerts ]; then
  for p in 1 $(pidof zygote) $(pidof zygote64); do nsenter --mount=/proc/$p/ns/mnt -- /system/bin/mount -o bind /system/etc/security/cacerts /apex/com.android.conscrypt/cacerts; done
fi
for p in $(pidof zygote) $(pidof zygote64); do nsenter --mount=/proc/$p/ns/mnt -- /system/bin/mount -o bind $D/hosts /system/etc/hosts || true; done
