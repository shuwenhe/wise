# Phase 2.1 — Executive dashboard

**PASS (static delivery test):** `/dashboard` serves a read-only page for authenticated tenant comparison and the evidence analysis endpoint. It displays labelled revenue and generic cost, changes, reporting periods, currency, source table, snapshot time, data-quality limitations, unavailable values, and returned validated recommendations. The service key is entered by the user and is not persisted in browser storage. It never presents fixtures as business data by default.

**PENDING:** real browser accessibility and responsive testing, production tenant data, risk presentation, an outstanding-decisions list, and real-model decision acceptance. Current dashboard explicitly says the list is unavailable. No unsupported profitability, cash-flow or gross-margin figures are displayed. Run `node tests/dashboard.test.js` for the static delivery check; this is not browser end-to-end validation.
