'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var invoice = require('../lib/invoice');
var pricing = require('../lib/pricing');
var reports = require('../lib/reports');
var tax = require('../lib/tax');

function makeBilledOrder(items, coupon) {
  var totals = pricing.computeTotals(items, coupon || '');
  return {
    id: 42,
    date: '2026-11-29',
    customer: 'Characterization Customer',
    coupon: coupon || '',
    items: items,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  };
}

test('CURRENT BEHAVIOUR: order pricing applies the configured HSN slab to billed totals', function () {
  var item = { id: 1, name: 'Rice', sku: 'RICE', hsn: '1006', price: 1000, qty: 1 };
  var totals = pricing.computeTotals([item], '');

  assert.equal(tax.getRateForItem(item), 0.05);
  assert.equal(totals.subtotal, 1000);
  assert.equal(totals.tax, 50);
  assert.equal(totals.cgst, 25);
  assert.equal(totals.sgst, 25);
  assert.equal(totals.total, 1050);
});

test('invoice uses the billed HSN slab when the saved line has no gstRate', function () {
  var order = makeBilledOrder([
    { id: 1, name: 'Rice', sku: 'RICE', hsn: '1006', price: 1000, qty: 1 }
  ]);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(figures.subtotal, 1000);
  assert.equal(figures.tax, 50);
  assert.equal(figures.cgst, 25);
  assert.equal(figures.sgst, 25);
  assert.equal(figures.total, 1050);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.rows[0].lineTax, 50);
});

test('reconciliation matches invoice tax and total to the billed HSN order', function () {
  var order = makeBilledOrder([
    { id: 1, name: 'Rice', sku: 'RICE', hsn: '1006', price: 1000, qty: 1 }
  ]);
  var result = reports.getGstReconciliation({ orders: [order] });

  assert.equal(result.totalChecked, 1);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.totalDelta, 0);
  assert.equal(result.rows[0].ledgerTax, 50);
  assert.equal(result.rows[0].invoiceTax, 50);
  assert.equal(result.rows[0].ledgerTotal, 1050);
  assert.equal(result.rows[0].invoiceTotal, 1050);
  assert.equal(result.rows[0].delta, 0);
  assert.equal(result.rows[0].matched, true);
});

test('invoice HTML prints billed HSN GST and has no reconciliation warning', function () {
  var order = makeBilledOrder([
    { id: 1, name: 'Rice', sku: 'RICE', hsn: '1006', price: 1000, qty: 1 }
  ]);
  var html = invoice.render(order);

  assert.match(html, /5%<\/td><td class="r">[^<]*50\.00<\/td>/);
  assert.match(html, /Invoice Total<\/td><td class="r">[^<]*1050\.00<\/td>/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice:/);
});

test('invoice coupon discount and post-discount GST match the billed coupon order', function () {
  var order = makeBilledOrder([
    { id: 2, name: 'Tea', sku: 'TEA', hsn: '0902', price: 3000, qty: 1 }
  ], 'SAVE10');
  var billed = pricing.computeTotals(order.items, order.coupon);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(billed.discount, 150);
  assert.equal(billed.tax, 513);
  assert.equal(billed.total, 3363);
  assert.equal(figures.discount, 150);
  assert.equal(figures.tax, 513);
  assert.equal(figures.total, 3363);
});

test('invoice interprets decimal gstRate the same way as pricing', function () {
  var item = { id: 3, name: 'Rice', sku: 'RICE', hsn: '1006', price: 1000, qty: 1, gstRate: 0.05 };
  var billed = pricing.computeTotals([item], '');
  var figures = invoice.computeInvoiceFigures(makeBilledOrder([item]));

  assert.equal(tax.getRateForItem(item), 0.05);
  assert.equal(billed.tax, 50);
  assert.equal(billed.total, 1050);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.tax, 50);
  assert.equal(figures.total, 1050);
});

test('invoice summary uses the same per-line GST rounding as pricing', function () {
  var items = [
    { id: 4, name: 'Tiny item A', price: 0.03, qty: 1 },
    { id: 5, name: 'Tiny item B', price: 0.03, qty: 1 }
  ];
  var billed = pricing.computeTotals(items, '');
  var figures = invoice.computeInvoiceFigures(makeBilledOrder(items));

  assert.equal(billed.tax, 0.02);
  assert.equal(billed.total, 0.08);
  assert.equal(figures.rows[0].lineTax, 0.01);
  assert.equal(figures.rows[1].lineTax, 0.01);
  assert.equal(figures.rows[0].lineTax + figures.rows[1].lineTax, 0.02);
  assert.equal(figures.tax, 0.02);
  assert.equal(figures.total, 0.08);
});
