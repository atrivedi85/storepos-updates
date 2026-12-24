// One-time clean-up, run when the Ledger object starts (the owner's decision, Dec 24 2026): FlyFast, the transport booking program,
// was removed and everything it had saved is erased FOR GOOD. Exactly these ten tables, written out one by one. Once they are gone
// this does nothing. It also takes the old 'fly' app switch off the logins. No other data is touched.
export function eraseRetired(L) {
  try {
    if (!L.one("SELECT 1 x FROM sqlite_master WHERE type='table' AND name IN ('ff_co','ff_member','ff_branch','ff_party','ff_lr','ff_ls','ff_inv','ff_cash','ff_seq','ff_log') LIMIT 1")) return false;
    L.ctx.storage.transactionSync(() => {
      for (const u of L.users()) if (u.apps && 'fly' in u.apps) { delete u.apps.fly; L.saveUser(u); }
      L.sql.exec('DROP TABLE IF EXISTS ff_co');
      L.sql.exec('DROP TABLE IF EXISTS ff_member');
      L.sql.exec('DROP TABLE IF EXISTS ff_branch');
      L.sql.exec('DROP TABLE IF EXISTS ff_party');
      L.sql.exec('DROP TABLE IF EXISTS ff_lr');
      L.sql.exec('DROP TABLE IF EXISTS ff_ls');
      L.sql.exec('DROP TABLE IF EXISTS ff_inv');
      L.sql.exec('DROP TABLE IF EXISTS ff_cash');
      L.sql.exec('DROP TABLE IF EXISTS ff_seq');
      L.sql.exec('DROP TABLE IF EXISTS ff_log');
      L.log('one-time clean-up: the saved data of the removed booking program was erased');
    });
    return true;
  } catch (e) { L.log('one-time clean-up did not run, it is tried again at the next start:', e && e.message); return false; }   // never stops sign-in
}
