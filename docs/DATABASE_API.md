# Database API status

There is no WISE database API or `finance.gross_profit` HTTP method yet. Phase 1.0 health behavior is unchanged. The separate `finance-decimal` proof accepts two non-negative fixed two-decimal totals on each stdin line, separated by one ASCII space, and emits their exact difference; this is an internal test executable, not an application API.

The selected future identity model is a trusted single-tenant service identity. A configured server-side tenant must be bound to each transaction, and any request-supplied `company_id` must either match that identity or be rejected. Configuration, authorization, database worker IPC, query execution, transaction handling, data provenance and the HTTP method are not implemented or tested.
