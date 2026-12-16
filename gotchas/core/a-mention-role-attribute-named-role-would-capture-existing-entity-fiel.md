# [core/mentions] A Mention Role Attribute Named `role` Would Capture Existing Entity Fields

- **Issue / Symptom**: Adding a `role` node attribute to the Mention extension made `data-role="admin"` appear on user mentions. Apps pass their whole entity (with a job-title `role` field) as suggestion props, and TipTap keeps every prop that matches a declared attribute.
- **Root Cause**: TipTap's mention `command` inserts `{ type, attrs: props }`, so any attribute name you declare picks up a same-named field from existing entity objects. Before, undeclared attributes were dropped.
- **Solution / Workaround**: The node attribute is `assetRole` (rendered as `data-role`). `extractMentionsFromDoc` reports it as `role`. Text syntax (`@fox:style`) is opt-in (`{ roles }`), because `@john:hi` already meant "mention john, then `:hi`". Only `preprocessMarkdownMentions` and `extractMentions` with `roles` set, and `findTextMentions`, read it.
