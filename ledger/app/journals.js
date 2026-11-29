/* Manual double-entry journals live in the same company file as the books. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, server = window.ledgerServer;
  if (!L) return;
  const { views, acts, journals, esc, money, usDate, today, uid, acc, modal, closeModal, storeName, storeOptions, stores } = L;
  const canPost = () => !server || server.current().role !== 'view';
  const journalById = id => journals().find(journal => journal.id === id);
  const currency = cents => money(cents / 100);
  const sums = lines => lines.reduce((total, { cents }) => {
    if (cents > 0) total.debit += cents;
    if (cents < 0) total.credit -= cents;
    return total;
  }, { debit: 0, credit: 0 });
  const canReverse = journal => canPost() && !journal.reversalOf && !journals().some(entry => entry.reversalOf === journal.id);

  function parseCents(value) {
    const parts = /^(\d*)(?:\.(\d{1,2}))?$/.exec(value);
    if (!parts || !value) return NaN;
    const [, whole, fraction = ''] = parts;
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(cents) && cents > 0 ? cents : NaN;
  }

  function validDate(value) {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function post(book, entry) {
    if (L.S !== book || !canPost()) return 'The books changed while this form was open. Open it again.';
    const previous = book.journals;
    book.journals = journals().concat({ ...entry, id: uid(), seq: Date.now() });
    if (!L.save()) {
      if (previous === undefined) delete book.journals;
      else book.journals = previous;
      return 'The journal could not be saved. Please try again.';
    }
    closeModal();
    L.render();
    L.toast(entry.reversalOf ? 'Reversal posted' : 'Journal posted');
    return '';
  }

  views.journals = () => {
    const list = journals().slice().sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq);
    const reversed = new Set(list.map(entry => entry.reversalOf));
    return `<div class="page-head"><div><h1>Journals</h1><p class="sub">${esc(L.S.company)}</p></div>
      ${canPost() ? '<button type="button" class="btn primary" data-act="journalNew">New journal entry</button>' : ''}</div>
      <section class="panel table-wrap"><table><thead><tr><th>Date</th><th>Description</th>${stores().length ? '<th>Store</th>' : ''}<th>Status</th><th class="num">Amount</th></tr></thead><tbody>
      ${list.map(entry => `<tr><td>${usDate(entry.date)}</td><td><button type="button" class="link" data-act="journalOpen" data-record="${esc(entry.id)}">${esc(entry.memo)}</button></td>
        ${stores().length ? '<td>' + esc(storeName(entry.store) || 'No store') + '</td>' : ''}<td>${entry.reversalOf ? 'Reversal' : reversed.has(entry.id) ? 'Reversed' : 'Posted'}</td>
        <td class="num">${currency(sums(entry.lines).debit)}</td></tr>`).join('') || `<tr><td class="empty" colspan="${stores().length ? 5 : 4}">No journal entries yet.</td></tr>`}
      </tbody></table></section>`;
  };

  acts.journalNew = () => {
    if (!canPost()) return;
    const book = L.S;
    const accounts = L.sortAccs(book.accounts.filter(a => !a.archived && !a.sample));
    const options = accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
    const row = `<div class="journal-line">
      <label class="field">Account<select name="account"><option value="">Choose an account</option>${options}</select></label>
      <label class="field">Debit<input name="debit" inputmode="decimal" maxlength="16" placeholder="0.00"></label>
      <label class="field">Credit<input name="credit" inputmode="decimal" maxlength="16" placeholder="0.00"></label>
      <button type="button" class="btn sm" data-remove>Remove line</button>
    </div>`;
    modal(`<h2>New journal entry</h2><form>
      <div class="grid business-fields"><label class="field">Posting date<input name="date" type="date" value="${today()}" required></label>
      ${stores().length ? `<label class="field">Store<select name="store">${storeOptions('')}</select></label>` : ''}
      <label class="field business-wide">Description<input name="memo" maxlength="240" required></label></div>
      <div class="journal-lines">${row.repeat(2)}</div>
      <div class="toolbar journal-totals"><button type="button" class="btn" data-add>Add line</button><output aria-live="polite"></output></div>
      <p class="muted small">Debits and credits must match. Check imported transactions before posting so you don’t record the same activity twice.</p>
      <p class="neg small" role="alert"></p><div class="actions"><button type="button" class="btn" data-cancel>Cancel</button>
      <button type="submit" class="btn primary">Post journal</button></div></form>`, card => {
      const form = card.querySelector('form'), lines = form.querySelector('.journal-lines');
      const output = form.querySelector('output'), alert = form.querySelector('[role=alert]');
      const read = () => [...lines.children].map(line => {
        const accountId = line.querySelector('select').value;
        const debit = line.querySelector('[name=debit]').value.trim();
        const credit = line.querySelector('[name=credit]').value.trim();
        const cents = debit ? parseCents(debit) : -parseCents(credit);
        return { accountId, debit, credit, cents };
      });
      const updateTotals = () => {
        const totals = sums(read().filter(line => !(line.debit && line.credit)));
        output.textContent = `Debits ${currency(totals.debit)} · Credits ${currency(totals.credit)}`;
        lines.querySelectorAll('[data-remove]').forEach(button => { button.disabled = lines.children.length <= 2; });
      };
      form.querySelector('[data-cancel]').onclick = closeModal;
      form.querySelector('[data-add]').onclick = () => {
        lines.insertAdjacentHTML('beforeend', row);
        lines.lastElementChild.querySelector('select').focus();
        updateTotals();
      };
      lines.onclick = event => {
        if (!event.target.matches('[data-remove]') || lines.children.length <= 2) return;
        event.target.closest('.journal-line').remove();
        form.querySelector('[data-add]').focus();
        updateTotals();
      };
      form.oninput = updateTotals;
      form.onsubmit = event => {
        event.preventDefault();
        const fields = new FormData(form);
        const date = fields.get('date'), memo = fields.get('memo').trim(), store = fields.get('store') || '';
        if (!validDate(date) || !memo) { alert.textContent = 'Enter a valid posting date and a description.'; return; }
        if (store && !stores().some(entry => entry.id === store)) { alert.textContent = 'Choose a store that still exists.'; return; }
        const entries = read().filter(line => line.accountId || line.debit || line.credit);
        if (entries.some(({ accountId, debit, credit, cents }) => !acc(accountId) || acc(accountId).archived || acc(accountId).sample || (debit && credit) || !Number.isSafeInteger(cents))) {
          alert.textContent = 'Choose an active account and enter one positive debit or credit on each line, with up to two decimal places.';
          return;
        }
        if (new Set(entries.map(line => line.accountId)).size < 2) { alert.textContent = 'Use at least two different accounts.'; return; }
        const { debit, credit } = sums(entries);
        if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)) { alert.textContent = 'The journal total is too large.'; return; }
        if (!debit || debit !== credit) { alert.textContent = 'Total debits and credits must match.'; return; }
        alert.textContent = post(book, { date, memo, store, lines: entries.map(({ accountId, cents }) => ({ accountId, cents })) });
      };
      updateTotals();
    });
  };

  acts.journalOpen = button => {
    const original = journalById(button.dataset.record);
    if (!original) return;
    const book = L.S;
    const reversal = journals().find(entry => entry.reversalOf === original.id);
    const { debit, credit } = sums(original.lines);
    modal(`<h2>Journal entry</h2><p><strong>${esc(original.memo)}</strong></p>
      <p class="muted">${usDate(original.date)}${stores().length ? ' · ' + esc(storeName(original.store) || 'No store') : ''}${reversal ? ' · Reversed on ' + usDate(reversal.date) : ''}</p>
      <div class="table-wrap"><table><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>
      ${original.lines.map(line => `<tr><td>${esc(acc(line.accountId)?.name || 'Missing account')}</td>
        <td class="num">${line.cents > 0 ? currency(line.cents) : '—'}</td><td class="num">${line.cents < 0 ? currency(-line.cents) : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><th scope="row">Total</th><td class="num">${currency(debit)}</td><td class="num">${currency(credit)}</td></tr></tfoot></table></div>
      <form>${canReverse(original) ? `<label class="field">Reversal date<input name="date" type="date" min="${esc(original.date)}" value="${today() < original.date ? esc(original.date) : today()}" required></label>
        <p class="neg small" role="alert"></p>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>Close</button>
      ${canReverse(original) ? '<button type="submit" class="btn">Post reversal</button>' : ''}</div></form>`, card => {
      card.querySelector('[data-close]').onclick = closeModal;
      card.querySelector('form').onsubmit = event => {
        event.preventDefault();
        if (!canReverse(original) || !event.currentTarget.elements.namedItem('date')) return;
        const form = event.currentTarget, date = form.elements.namedItem('date').value, alert = form.querySelector('[role=alert]');
        if (!validDate(date) || date < original.date) { alert.textContent = 'Choose a valid date on or after the original posting date.'; return; }
        alert.textContent = post(book, { date, memo: 'Reversal of: ' + original.memo, store: original.store, reversalOf: original.id,
          lines: original.lines.map(({ accountId, cents }) => ({ accountId, cents: -cents })) });
      };
    });
  };
})();
