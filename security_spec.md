# Firestore Security Specification — PulseFlow AI

## 1. Data Invariants
1. **Strict Multi-Tenant Ownership**: Every workspace resource (`leadLists`, `leads`, `senderAccounts`, `campaigns`, `pipelines`, `outreachLogs`, `conversations`, `workspaceSettings`) MUST carry an `ownerId` matching `request.auth.uid` of a verified user (`request.auth.token.email_verified == true`).
2. **Master Gate Subcollections**: Any message in `/conversations/{convId}/messages/{messageId}` MUST reference an existing parent `/conversations/{convId}` owned by `request.auth.uid`, validated via `get()`/`exists()`.
3. **Immutable Audit & Temporal Integrity**: `ownerId` and `createdAt` are strictly immutable after document creation. `createdAt` on create and `updatedAt` on update MUST equal `request.time`.
4. **Bounded Strings & Lists**: Every string field has an explicit `.size()` ceiling, and every array (`tags`, `selectedAccountIds`, `nodes`, `edges`, `customTags`, `autoTagRules`) has a strict `.size() <= MAX` bound.
5. **Valid Path IDs**: All single-document operations (`get`, `create`, `update`, `delete`) enforce `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$` and `<= 128` chars).
6. **PII Isolation**: Leads, sender accounts, outreach logs, and conversations contain PII (emails, phones, addresses) and NEVER permit unauthenticated or cross-tenant reads (`list` rules explicitly filter on `resource.data.ownerId == request.auth.uid`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read on `/leads/lead_1` -> `PERMISSION_DENIED`
2. Cross-tenant `get` on `/leads/other_user_lead` -> `PERMISSION_DENIED`
3. Unfiltered `list` query on `/leads` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`
4. Identity spoofing on create: `/leads/lead_2` with `ownerId: "victim_uid"` -> `PERMISSION_DENIED`
5. Shadow field injection ("Ghost Field") on create/update: `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`
6. Unverified email write (`email_verified: false`) on `/senderAccounts/acc_1` -> `PERMISSION_DENIED`
7. Client-forged timestamp on create: `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time` -> `PERMISSION_DENIED`
8. Mutating immutable `ownerId` or `createdAt` during `update` -> `PERMISSION_DENIED`
9. Invalid document ID poisoning (`id` > 128 chars or containing invalid symbols) -> `PERMISSION_DENIED`
10. Array exhaustion attack: `tags` array with 50 items (> 20 limit) -> `PERMISSION_DENIED`
11. Invalid enum value for `pipelineState` (`"HACKED_STATE"`) -> `PERMISSION_DENIED`
12. Orphaned subcollection message in `/conversations/nonexistent/messages/m1` -> `PERMISSION_DENIED`
