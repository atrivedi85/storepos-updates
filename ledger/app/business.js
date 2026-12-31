/* Quotes, invoices, and bills use the same locked company file as the Ledger Desk books. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, server = window.ledgerServer;
  if (!L) return;
  const { acts, views, esc, money, today, usDate, uid, modal, closeModal, render, save, toast } = L;
  const $ = selector => document.querySelector(selector);
  const empty = { contacts: [], items: [], documents: [] };
  const books = () => L.S.business || empty;
  const canEdit = () => !server || server.current().role !== 'view';
  const types = {
    quote: { view: 'salesQuotes', title: 'Quotes', single: 'quote', prefix: 'QUO', contact: 'customer' },
    invoice: { view: 'salesInvoices', title: 'Invoices', single: 'invoice', prefix: 'INV', contact: 'customer' },
    bill: { view: 'purchaseBills', title: 'Bills', single: 'bill', prefix: 'BILL', contact: 'supplier' },
  };
  const selected = {};
  const currency = cents => money(cents / 100);
  const sum = lines => lines.reduce((total, line) => total + line.total, 0);
  const total = doc => sum(doc.lines) - (doc.discount || 0);
  const contactOptions = type => books().contacts.filter(c => c.kind === type || c.kind === 'both');
  const get = (name, id) => books()[name].find(item => item.id === id);
  const error = (form, message) => { form.querySelector('.form-error').textContent = message; };
  const action = (key, title, id = '', primary = false) =>
    `<button type="button" class="btn ${primary ? 'primary' : ''}" data-act="${key}" data-record="${esc(id)}">${esc(title)}</button>`;
  const heading = (title, detail, buttons = '') => `<div class="page-head"><div><h1>${esc(title)}</h1><p class="sub">${esc(detail)}</p></div><div class="toolbar business-actions">${buttons}</div></div>`;
  const options = (list, current, label) => list.map(entry =>
    `<option value="${esc(entry.id)}"${entry.id === current ? ' selected' : ''}>${esc(label(entry))}</option>`).join('');
  const noRows = (span, message) => `<tr><td colspan="${span}" class="empty">${esc(message)}</td></tr>`;

  function change(update, message) {
    if (!canEdit()) return;
    const state = L.S.business ||= { contacts: [], items: [], documents: [] };
    update(state);
    save();
    closeModal();
    render();
    toast(message);
  }

  function decimal(value, precision) {
    const [whole, fraction = ''] = value.trim().split('.');
    if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > precision || value.split('.').length > 2) return NaN;
    const result = Number(whole) * 10 ** precision + Number(fraction.padEnd(precision, '0'));
    return Number.isSafeInteger(result) ? result : NaN;
  }

  function editForm(title, fields, submit, apply) {
    if (!canEdit()) return;
    modal(`<h2>${esc(title)}</h2><form class="business-form">${fields}
      <p class="form-error neg small" role="alert"></p><div class="actions"><button type="button" class="btn" data-dismiss>Cancel</button>
      <button class="btn primary" type="submit">${esc(submit)}</button></div></form>`, card => {
      const form = card.querySelector('form');
      form.querySelector('[data-dismiss]').onclick = closeModal;
      form.onsubmit = event => { event.preventDefault(); apply(form, new FormData(form)); };
    });
  }

  const field = (label, name, value, attributes = '') =>
    `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attributes.includes('type=') ? '' : 'type="text"'} ${attributes}></label>`;

  views.contacts = () => heading('Customers & suppliers', L.S.company, canEdit() ? action('businessContact', 'New contact', '', true) : '') +
    `<section class="panel table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Email</th><th>Phone</th><th></th></tr></thead><tbody>
    ${books().contacts.map(c => `<tr><td>${esc(c.name)}${c.archived ? ' <span class="chip">Archived</span>' : ''}</td><td>${({ customer: 'Customer', supplier: 'Supplier', both: 'Both' })[c.kind]}</td>
      <td>${esc(c.email)}</td><td>${esc(c.phone)}</td><td>${canEdit() ? action('businessContact', 'Edit', c.id) : ''}</td></tr>`).join('') || noRows(5, 'No customers or suppliers yet.')}
    </tbody></table></section>`;

  acts.businessContact = button => {
    const id = button.dataset.record, old = get('contacts', id) || {};
    editForm(id ? 'Edit contact' : 'New contact', `<div class="grid business-fields">
      ${field('Name', 'name', old.name, 'required maxlength="100"')}
      <label class="field">Type<select name="kind">${options([{ id: 'customer' }, { id: 'supplier' }, { id: 'both' }], old.kind, k => ({ customer: 'Customer', supplier: 'Supplier', both: 'Both' })[k.id])}</select></label>
      ${field('Email', 'email', old.email, 'type="email" maxlength="120"')}${field('Phone', 'phone', old.phone, 'type="tel" maxlength="50"')}
      <label class="field business-wide">Address<textarea name="address" maxlength="300">${esc(old.address)}</textarea></label>
      ${id ? `<label><input type="checkbox" name="archived"${old.archived ? ' checked' : ''}> Archived</label>` : ''}</div>`, 'Save contact', (form, values) => {
      const name = values.get('name').trim();
      if (!name) return error(form, 'Enter a name.');
      if (books().contacts.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) return error(form, 'A contact already uses that name.');
      const row = { id: id || uid(), name, kind: values.get('kind'), email: values.get('email').trim(), phone: values.get('phone').trim(),
        address: values.get('address').trim(), archived: values.has('archived') };
      change(state => { state.contacts = state.contacts.filter(c => c.id !== id).concat(row).sort((a, b) => a.name.localeCompare(b.name)); }, 'Contact saved');
    });
  };

  views.items = () => heading('Items', L.S.company, canEdit() ? action('businessItem', 'New item', '', true) : '') +
    `<section class="panel table-wrap"><table><thead><tr><th>Name</th><th>SKU</th><th class="num">Selling price</th><th class="num">Purchase cost</th><th></th></tr></thead><tbody>
    ${books().items.map(item => `<tr><td>${esc(item.name)}${item.archived ? ' <span class="chip">Archived</span>' : ''}</td><td>${esc(item.sku)}</td>
      <td class="num">${currency(item.price)}</td><td class="num">${currency(item.cost)}</td><td>${canEdit() ? action('businessItem', 'Edit', item.id) : ''}</td></tr>`).join('') || noRows(5, 'Add items or services to reuse on quotes, invoices, and bills.')}
    </tbody></table></section>`;

  acts.businessItem = button => {
    const id = button.dataset.record, old = get('items', id) || {};
    editForm(id ? 'Edit item' : 'New item', `<div class="grid business-fields">
      ${field('Name', 'name', old.name, 'required maxlength="120"')}${field('SKU', 'sku', old.sku, 'maxlength="64"')}
      ${field('Selling price', 'price', ((old.price || 0) / 100).toFixed(2), 'required inputmode="decimal"')}
      ${field('Purchase cost', 'cost', ((old.cost || 0) / 100).toFixed(2), 'required inputmode="decimal"')}
      ${id ? `<label><input type="checkbox" name="archived"${old.archived ? ' checked' : ''}> Archived</label>` : ''}</div>`, 'Save item', (form, values) => {
      const name = values.get('name').trim(), sku = values.get('sku').trim();
      const price = decimal(values.get('price'), 2), cost = decimal(values.get('cost'), 2);
      if (!name || !Number.isFinite(price) || !Number.isFinite(cost)) return error(form, 'Enter a name and valid prices with up to two decimal places.');
      if (sku && books().items.some(item => item.id !== id && item.sku.toLowerCase() === sku.toLowerCase())) return error(form, 'An item already uses that SKU.');
      const item = { id: id || uid(), name, sku, price, cost, archived: values.has('archived') };
      change(state => { state.items = state.items.filter(row => row.id !== id).concat(item).sort((a, b) => a.name.localeCompare(b.name)); }, 'Item saved');
    });
  };

  function documentEditor(kind, draft = {}, quote = null) {
    if (!canEdit() || (draft.id && draft.state !== 'draft')) return;
    const type = types[kind], contacts = contactOptions(type.contact).filter(c => !c.archived || c.id === draft.contact?.id);
    const source = quote || draft, items = books().items.filter(item => !item.archived);
    if (!contacts.length) { toast('Add a ' + type.contact + ' in Customers & suppliers first.'); return; }
    const row = line => `<div class="business-line">
      <label class="field">Item<select data-catalog><option value="">Custom line</option>${options(items, line.itemId, item => item.name)}</select></label>
      ${field('Description', 'lineName', line.name, 'required maxlength="150"')}
      ${field('Quantity', 'lineQty', line.quantity ? line.quantity / 1000 : 1, 'required inputmode="decimal"')}
      ${field('Unit price', 'linePrice', line.rate == null ? '' : (line.rate / 100).toFixed(2), 'required inputmode="decimal"')}
      <button class="btn sm" type="button" data-remove aria-label="Remove line">Remove</button></div>`;
    editForm(draft.id ? 'Edit ' + draft.number : 'New ' + type.single, `<div class="grid business-fields">
      <label class="field">${type.contact === 'customer' ? 'Customer' : 'Supplier'}<select name="contact" required>
      ${options(contacts, source.contact?.id, c => c.name)}</select></label>
      ${field('Date', 'date', draft.date || today(), 'type="date" required')}
      ${kind === 'invoice' || kind === 'bill' ? field('Due date', 'due', draft.due, 'type="date"') : ''}
      ${kind === 'bill' ? field('Supplier reference', 'reference', draft.reference, 'maxlength="80"') : ''}
      ${field('Discount (%)', 'discount', (source.discountRate || 0) / 100, 'required inputmode="decimal"')}
      </div><div class="business-lines">${(source.lines || [{}]).map(row).join('')}</div>
      <button type="button" class="btn sm" data-add-line>Add line</button>
      <label class="field business-notes">Notes<textarea name="notes" maxlength="1000">${esc(source.notes)}</textarea></label>`,
    'Save draft', (form, fields) => {
      const record = draft.id && get('documents', draft.id);
      const parent = quote && get('documents', quote.id);
      if ((draft.id && record?.state !== 'draft') || (quote && (!parent || parent.state !== 'issued' || parent.invoiceId))) return error(form, 'This document changed. Close it and try again.');
      const contact = contacts.find(c => c.id === fields.get('contact'));
      const schedule = { date: fields.get('date'), due: fields.get('due') || '' };
      if (!contact || !schedule.date || (schedule.due && schedule.due < schedule.date)) return error(form, 'Choose a contact and make sure the due date is on or after the document date.');
      const lines = [...form.querySelectorAll('.business-line')].map(el => {
        const name = el.querySelector('[name="lineName"]').value.trim();
        const quantity = decimal(el.querySelector('[name="lineQty"]').value, 3);
        const rate = decimal(el.querySelector('[name="linePrice"]').value, 2);
        const product = quantity * rate;
        return { name, quantity, rate, total: Number.isSafeInteger(product) ? Math.round(product / 1000) : NaN, itemId: el.querySelector('[data-catalog]').value };
      });
      if (!lines.length || lines.some(line => !line.name || line.quantity <= 0 || !Number.isFinite(line.total)) || !Number.isSafeInteger(sum(lines)) || sum(lines) <= 0) {
        return error(form, 'Enter a description, positive quantity, and a valid price for each line. The total must be above zero.');
      }
      const discountRate = decimal(fields.get('discount'), 2), subtotal = sum(lines);
      if (!Number.isFinite(discountRate) || discountRate > 10000 || !Number.isSafeInteger(subtotal * discountRate)) return error(form, 'Enter a discount between 0 and 100%.');
      const discount = Math.round(subtotal * discountRate / 10000);
      if (subtotal <= discount) return error(form, 'The total after discount must be above zero.');
      const nr = draft.nr || books().documents.filter(doc => doc.kind === kind).reduce((n, doc) => Math.max(n, doc.nr), 0) + 1;
      const next = {
        ...schedule, id: draft.id || uid(), kind, nr, number: type.prefix + '-' + String(nr).padStart(4, '0'), state: 'draft',
        contact: { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, address: contact.address },
        lines, discount, discountRate, notes: fields.get('notes').trim(), reference: fields.get('reference')?.trim() || '', quoteId: draft.quoteId || quote?.id || '',
      };
      change(state => {
        state.documents = state.documents.filter(doc => doc.id !== next.id).concat(next);
        if (parent) parent.invoiceId = next.id;
        selected[kind] = next.id;
      }, 'Draft saved');
      L.go(type.view);
    });
    const form = $('#modalCard form'), lines = form.querySelector('.business-lines');
    form.querySelector('[data-add-line]').onclick = () => { if (lines.children.length < 100) lines.insertAdjacentHTML('beforeend', row({})); };
    lines.onclick = e => {
      const remove = e.target.closest('[data-remove]');
      if (remove && lines.children.length > 1) remove.closest('.business-line').remove();
    };
    lines.onchange = e => {
      if (!e.target.matches('[data-catalog]')) return;
      const item = get('items', e.target.value), line = e.target.closest('.business-line');
      if (item) {
        line.querySelector('[name="lineName"]').value = item.name;
        line.querySelector('[name="linePrice"]').value = ((kind === 'bill' ? item.cost : item.price) / 100).toFixed(2);
      }
    };
  }

  const paymentCents = t => Math.round(Math.abs(t.amount) * 100);
  const validPayment = (doc, t) => !!t.date && t.date <= today() && !t.ignored && !t.transferWith && !t.matchOf && (doc.kind === 'invoice'
    ? t.amount > 0 && t.source === 'income' && L.acc(t.categoryId)?.type === 'income'
    : t.amount < 0 && L.acc(t.categoryId)?.type === 'expense');
  const payments = doc => doc.kind === 'quote' ? [] : L.S.txns.filter(t => t.businessDocument === doc.id && validPayment(doc, t));
  const remaining = doc => total(doc) - payments(doc).reduce((total, txn) => total + paymentCents(txn), 0);

  function status(doc) {
    if (doc.state === 'draft') return 'Draft';
    if (doc.state === 'void') return 'Void';
    if (doc.kind === 'quote') return doc.invoiceId ? 'Converted' : 'Issued';
    const due = remaining(doc);
    if (due < 0) return 'Overpaid';
    if (due === 0) return 'Paid';
    if (doc.due && doc.due < today()) return 'Overdue';
    return due < total(doc) ? 'Part paid' : 'Open';
  }

  function documentPage(doc) {
    const type = types[doc.kind], due = remaining(doc);
    const linked = doc.kind === 'quote' ? [] : L.S.txns.filter(t => t.businessDocument === doc.id);
    let buttons = action('businessBack', 'Back', doc.kind) + action('businessPrint', 'Print');
    if (canEdit() && doc.state === 'draft') buttons += action('businessEditDoc', 'Edit draft', doc.id) + action('businessIssue', 'Issue ' + type.single, doc.id, true);
    if (canEdit() && doc.state === 'issued' && doc.kind === 'quote' && !doc.invoiceId) buttons += action('businessConvert', 'Create invoice', doc.id, true);
    if (canEdit() && doc.state === 'issued' && doc.kind !== 'quote' && due > 0) {
      buttons += action('businessLink', 'Link recorded payment', doc.id);
      if (doc.kind === 'invoice') buttons += action('businessIncome', 'Record payment', doc.id, true);
    }
    if (canEdit() && doc.state !== 'void' && !doc.invoiceId && !linked.length) buttons += action('businessVoid', 'Void', doc.id);
    if (doc.att && doc.att.length && window.ledgerPhotos) buttons += action('businessPhoto', '📎 See the photo', doc.id);
    return heading(doc.number, status(doc), buttons) + `<section class="panel business-document" data-print-doc>
      <div class="report-heading"><div><h2>${esc(L.S.company)}</h2><p class="sub">${esc(doc.number)} · ${status(doc)}</p></div><div>${usDate(doc.date)}${doc.due ? ' · Due ' + usDate(doc.due) : ''}</div></div>
      <p><strong>${esc(doc.contact.name)}</strong>${doc.contact.address ? `<br><span class="business-address">${esc(doc.contact.address)}</span>` : ''}${doc.contact.email ? '<br>' + esc(doc.contact.email) : ''}</p>
      ${doc.reference ? '<p>Supplier reference: ' + esc(doc.reference) + '</p>' : ''}
      ${doc.categoryId && L.acc(doc.categoryId) ? '<p>Category: ' + esc(L.acc(doc.categoryId).name) + '</p>' : ''}
      <div class="table-wrap"><table><thead><tr><th>Description</th><th class="num">Quantity</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
      <tbody>${doc.lines.map(line => `<tr><td>${esc(line.name)}</td><td class="num">${line.quantity / 1000}</td><td class="num">${currency(line.rate)}</td><td class="num">${currency(line.total)}</td></tr>`).join('')}</tbody>
      <tfoot>${doc.discount ? `<tr><th colspan="3">Subtotal</th><td class="num">${currency(sum(doc.lines))}</td></tr><tr><th colspan="3">Discount</th><td class="num">${currency(doc.discount)}</td></tr>` : ''}
      <tr><th colspan="3">Total</th><td class="num">${currency(total(doc))}</td></tr>
      ${doc.kind !== 'quote' ? `<tr><th colspan="3">${due < 0 ? 'Overpayment' : 'Balance due'}</th><td class="num">${currency(Math.abs(due))}</td></tr>` : ''}</tfoot></table></div>
      ${doc.notes ? '<p class="business-address">' + esc(doc.notes) + '</p>' : ''}
      </section>${linked.length ? `<section class="panel business-payments"><h2>Linked payments</h2><div class="table-wrap"><table><tbody>${linked.map(t =>
      `<tr><td>${usDate(t.date)}</td><td>${esc(t.payee)}${validPayment(doc, t) ? '' : ' <span class="chip">Excluded</span>'}</td>
      <td class="num">${currency(paymentCents(t))}</td><td>${canEdit() ? action('businessUnlink', 'Unlink', t.id) : ''}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  }

  for (const [kind, type] of Object.entries(types)) {
    views[type.view] = () => {
      const doc = get('documents', selected[kind]);
      if (doc) return documentPage(doc);
      const rows = books().documents.filter(row => row.kind === kind).sort((a, b) => b.nr - a.nr);
      const scan = kind === 'bill' && canEdit() && views.scan ? '<button type="button" class="btn scan-cta" data-act="goto" data-v="scan">Scan a bill or receipt</button>' : '';
      return heading(type.title, L.S.company, scan + (canEdit() ? action('businessNewDoc', 'New ' + type.single, kind, true) : '')) +
        `<section class="panel table-wrap biz-list"><table><thead><tr><th>Number</th><th>Date</th><th>Contact</th><th>Status</th><th class="num">Total</th>
        ${kind !== 'quote' ? '<th class="num">Balance due</th>' : ''}</tr></thead><tbody>${rows.map(row => `<tr><td>${action('businessOpenDoc', row.number, row.id)}</td>
        <td>${usDate(row.date)}</td><td>${esc(row.contact.name)}</td><td><span class="chip">${status(row)}</span></td><td class="num">${currency(total(row))}</td>
        ${kind !== 'quote' ? '<td class="num">' + (row.state === 'void' ? '—' : currency(Math.max(0, remaining(row)))) + '</td>' : ''}</tr>`).join('') ||
        noRows(kind === 'quote' ? 5 : 6, 'No ' + type.title.toLowerCase() + ' yet.')}</tbody></table></section>`;
    };
  }

  views.businessPayments = () => {
    const docs = new Map(books().documents.filter(doc => doc.kind !== 'quote').map(doc => [doc.id, doc]));
    const rows = L.S.txns.filter(txn => docs.has(txn.businessDocument)).sort((a, b) => b.date.localeCompare(a.date));
    return heading('Payments', L.S.company) + `<section class="panel table-wrap"><table><thead><tr><th>Date</th><th>Payee</th><th>Document</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>${rows.map(txn => {
      const doc = docs.get(txn.businessDocument);
      return `<tr><td>${usDate(txn.date)}</td><td>${esc(txn.payee)}</td><td>${action('businessOpenDoc', doc.number, doc.id)}</td>
        <td class="num">${currency(paymentCents(txn))}</td><td>${validPayment(doc, txn) ? 'Linked' : 'Excluded'}</td></tr>`;
    }).join('') || noRows(5, 'Payments appear here after you record or link them to an invoice or bill.')}</tbody></table></section>`;
  };

  // What is still open, for the phone home screen (phone.js)
  L.openDocuments = () => {
    const out = { invoice: { count: 0, cents: 0, overdue: 0 }, bill: { count: 0, cents: 0, overdue: 0 } };
    for (const doc of books().documents) {
      if (doc.state !== 'issued' || doc.kind === 'quote') continue;
      const due = remaining(doc);
      if (due <= 0) continue;
      const sumUp = out[doc.kind];
      sumUp.count++; sumUp.cents += due;
      if (doc.due && doc.due < today()) sumUp.overdue++;
    }
    return out;
  };

  L.businessSummary = (from, to) => {
    const documents = books().documents.filter(doc => doc.state === 'issued' && doc.kind !== 'quote' && doc.date >= from && doc.date <= to);
    if (!documents.length) return '';
    const amounts = { invoice: { paid: 0, open: 0 }, bill: { paid: 0, open: 0 } };
    for (const doc of documents) {
      const due = remaining(doc);
      amounts[doc.kind].paid += total(doc) - due;
      amounts[doc.kind].open += Math.max(0, due);
    }
    const card = (kind, label, value) => `<button type="button" class="panel kpi kpi-action" data-act="goto" data-v="${types[kind].view}">
      <span class="lbl">${label}</span><span class="val">${currency(value)}</span></button>`;
    return `<div class="grid kpis business-summary">${card('invoice', 'Invoice payments received', amounts.invoice.paid)}
      ${card('invoice', 'Open invoices', amounts.invoice.open)}${card('bill', 'Bill payments made', amounts.bill.paid)}
      ${card('bill', 'Open bills', amounts.bill.open)}</div>`;
  };

  acts.businessNewDoc = b => documentEditor(b.dataset.record);
  acts.businessOpenDoc = b => { const doc = get('documents', b.dataset.record); if (doc) { selected[doc.kind] = doc.id; L.go(types[doc.kind].view); } };
  acts.businessEditDoc = b => { const doc = get('documents', b.dataset.record); if (doc) documentEditor(doc.kind, doc); };
  acts.businessBack = b => { delete selected[b.dataset.record]; render(); };
  acts.businessIssue = b => {
    const doc = get('documents', b.dataset.record);
    if (doc?.state === 'draft') change(() => { doc.state = 'issued'; }, 'Document issued');
  };
  acts.businessConvert = b => {
    const doc = get('documents', b.dataset.record);
    if (doc?.kind === 'quote' && doc.state === 'issued' && !doc.invoiceId) documentEditor('invoice', {}, doc);
  };
  acts.businessVoid = async b => {
    const id = b.dataset.record, previous = get('documents', id);
    if (!canEdit() || !previous || !(await L.confirmBox('Void ' + previous.number + '?', 'The document stays in your history.', 'Void document', true))) return;
    const doc = get('documents', id);
    if (!doc || doc.invoiceId || L.S.txns.some(t => t.businessDocument === id)) return toast('Unlink payments before voiding this document.');
    change(() => {
      doc.state = 'void';
      const quote = get('documents', doc.quoteId);
      if (quote?.invoiceId === doc.id) delete quote.invoiceId;
    }, 'Document voided');
  };
  acts.businessPrint = () => {
    document.body.classList.add('printing-business');
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-business'), { once: true });
    window.print();
  };

  acts.businessPhoto = b => { const doc = get('documents', b.dataset.record); if (doc?.att && window.ledgerPhotos) window.ledgerPhotos.view(doc.att); };

  // A scanned bill knows its category, so a payment from the bank that has none yet can be linked and takes the bill's
  const takesCategory = (doc, t) => doc.kind === 'bill' && !!L.acc(doc.categoryId) && L.isUncat(t) && t.amount < 0 && !t.ignored && !t.transferWith && !t.matchOf &&
    !t.businessDocument && t.date <= today() && paymentCents(t) <= remaining(doc);

  function linkError(doc, txn, allowNew) {
    if (!doc || doc.state !== 'issued' || !txn || !validPayment(doc, txn) || txn.businessDocument) return 'That payment is no longer available.';
    if (paymentCents(txn) > remaining(doc)) return 'The payment is above the balance due.';
    if (allowNew && doc.kind !== 'invoice') return 'Record a supplier payment in Transactions first.';
    return '';
  }

  acts.businessIncome = b => {
    const doc = get('documents', b.dataset.record);
    if (!canEdit() || doc?.kind !== 'invoice' || doc.state !== 'issued' || remaining(doc) <= 0) return;
    L.incomeModal(null, { amount: remaining(doc) / 100, payee: doc.contact.name, memo: doc.number, prepare: txn => {
      const message = linkError(get('documents', doc.id), txn, true);
      if (!message) txn.businessDocument = doc.id;
      return message;
    } });
  };
  acts.businessLink = b => {
    const doc = get('documents', b.dataset.record);
    if (!canEdit() || !doc || doc.kind === 'quote' || doc.state !== 'issued') return;
    const candidates = L.S.txns.filter(t => !linkError(doc, t) || takesCategory(doc, t)).sort((a, b) => b.date.localeCompare(a.date));
    if (!candidates.length) return toast(doc.kind === 'bill' ? 'No matching expense is available. Record or categorize the payment in Transactions first.' : 'No matching income is available. Use Record payment to record it.');
    editForm('Link recorded payment', `<label class="field">Transaction<select name="txn" required>${options(candidates, '', t =>
      usDate(t.date) + ' · ' + t.payee + ' · ' + currency(paymentCents(t)))}</select></label>`, 'Link payment', (form, values) => {
      const txn = L.S.txns.find(t => t.id === values.get('txn'));
      const now = get('documents', doc.id), sort = !!now && !!txn && takesCategory(now, txn);
      const message = sort ? '' : linkError(now, txn);
      if (message) return error(form, message);
      change(() => { if (sort) { txn.categoryId = now.categoryId; delete txn.why; } txn.businessDocument = doc.id; }, 'Payment linked');
    });
  };
  acts.businessUnlink = b => {
    const txn = L.S.txns.find(t => t.id === b.dataset.record);
    if (txn?.businessDocument) change(() => { delete txn.businessDocument; }, 'Payment unlinked. The transaction is still in your books.');
  };

  const storeAccess = { list: null, busy: false, error: '' };
  views.storePos = () => heading('Store POS', 'Open a store you already have access to.', action('businessPosRefresh', 'Refresh')) +
    `<section class="panel">${storeAccess.busy ? '<p>Checking your stores…</p>' : storeAccess.error ? '<p class="neg">' + esc(storeAccess.error) + '</p>' :
    storeAccess.list?.length ? `<div class="table-wrap"><table><thead><tr><th>Store</th><th>Access</th><th></th></tr></thead><tbody>${storeAccess.list.map(s => `<tr>
      <td>${esc(s.name)}</td><td>${esc(({ owner: 'Owner', manager: 'Manager', reports: 'Reports only', cashier: 'Cashier' })[s.role] || '')}</td>
      <td>${s.pending ? 'Waiting for store access' : `<a class="link" href="/backoffice/?store=${encodeURIComponent(s.storeId)}">Open back office</a>`}</td></tr>`).join('')}</tbody></table></div>` :
    '<p>No linked stores yet. Link your store from Store POS, then refresh here.</p>'}</section>`;
  acts.businessPosRefresh = async () => {
    if (!server || storeAccess.busy) return;
    storeAccess.busy = true;
    storeAccess.error = '';
    if (L.view === 'storePos') render();
    try {
      const result = await server.api('/api/pos/stores');
      storeAccess.list = (result.stores || []).map(({ name, role, storeId, pending }) => ({ name, role, storeId, pending }));
    }
    catch { storeAccess.error = 'Could not load your stores. Try refreshing.'; }
    finally { storeAccess.busy = false; if (L.view === 'storePos') render(); }
  };
  L.afterRender.storePos = () => { if (storeAccess.list === null && !storeAccess.busy && !storeAccess.error) void acts.businessPosRefresh(); };
})();
