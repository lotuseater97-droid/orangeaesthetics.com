# Orange Aesthetics inventory operations
Status: pure inventory calculations only; not connected to live stock or purchasing.

## Business workflows
- Maintain product SKU, description, reorder threshold, supplier, pack size and optional lot/expiry data.
- Receive purchases as signed inventory movements, consume supplies on approved operations, and reconcile physical counts through auditable adjustments.
- Alert for low/negative stock, expiring/expired lots and movements referencing missing items.
- Suggest reorder quantities rounded to supplier pack sizes.
- Separate retail skincare from medical supplies; clinical medication handling requires additional controls, regulatory review, storage-temperature monitoring, authorized dispensing and recall processes.
- Use immutable movement history and authorized, reason-coded corrections; never silently overwrite historical counts.

## Production prerequisites
Dedicated database and authenticated staff access; transaction-safe stock updates; lot-to-receipt linkage; verified vendor records; reconciliation of physical counts; notification queue and audited inventory adjustments. No medical treatment may be authorized by this inventory module.

## Medication scan review candidate — 2026-12-11 Pacific
Issue #9 owner approval: use phone camera in protected portal. First bounded source slice provides local native barcode detection when supported, existing local QR decoder fallback, manual entry, exact GS1/GTIN parsing and a read-only workforce review panel. Product matches are deliberately not established from public catalog or barcode alone. No stock mutations, actual supplier mapping, vial issuance, costs, clinical authority or deployment. Native DataMatrix support varies by browser; real iPhone/Android and Anazao label samples required. Next implement authoritative supplier mapping and canonical per-container receipts/lot and opening/discard history with restricted runtime and transactional idempotency. Exact candidate CI required; no canonical task promotion.
