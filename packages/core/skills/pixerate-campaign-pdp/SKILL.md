---
name: pixerate-campaign-pdp
description: Multi-shot product detail page and lookbook campaign workflow using Pixerate AI generation tools - planning a balanced shot sheet from product references, locking palette and lighting notes, checking model reference support with plan_generation, estimating batch cost before generating, and revising individual shots via history without losing consistency. Use when asked to build a PDP gallery, campaign shoot, lookbook set, or multi-angle product series from reference assets, or when plan_generation, estimate_generation, generate and vary_generation are available. Load with pixerate-generation, which lists every tool.
metadata:
  kind: workflow
  reference: pixerate-generation
---

# Building a PDP and campaign shot set

A product detail page (PDP) or campaign set works as a cohesive shoot, not unrelated single
images. Plan the shot roles upfront, lock the product reference and lighting direction across
every prompt, verify the model supports the required reference role and aspect ratios, and
revise individual shots through history rather than re-rolling the whole set.

This skill is the method. `pixerate-generation` has the full tool reference; for cutting out
and grounding single shots afterward, see `pixerate-image-product-photo`. See
`references/shoot-sheet.md` for shot roles and consistency checks.

## Goal and quality bar

- Every shot in the set serves a distinct role (hero, detail/texture, scale/in-use, lifestyle,
  or packaging) with no redundant angles.
- Every shot passes the user's product reference asset with a supported role and a planner check
  that keeps the reference intact (`strategy: "error"` or `"upgrade"`).
- Combined cost across the set is estimated (`estimate_generation`) and confirmed before
  generating.
- Each shot uses a unique, descriptive `idempotencyKey`; single-shot revisions use
  `vary_generation` from the recorded generation rather than changing unrelated shots.

## Inputs to confirm

- **Product reference asset(s):** id and role supported by the chosen model (never invent ids).
- **Shot list and count:** which angles or contexts the gallery needs (default 3–5 distinct
  roles).
- **Target format and budget:** aspect ratio(s) for storefront/social and spend limit.
- **Brand or house style:** check `check_generation_style` / `apply_generation_style` if active.

## Working method

1. **Plan the shoot sheet.** Define each shot's role, framing, lighting/backdrop continuity and
   target aspect ratio (see `references/shoot-sheet.md`).
2. **Select a reference-capable model.** Call `list_models` (`media: "image"`) and inspect
   `requestSchema` so both the target aspect ratios and the required reference role are
   supported with sufficient capacity.
3. **Validate each shot.** Apply house style if configured (`apply_generation_style`), then call
   `plan_generation` per shot using `strategy: "error"` or `"upgrade"` so references are never
   silently dropped.
   **Check:** `ok: true` and every intended reference appears in the planned request.
4. **Estimate the full batch.** Call `estimate_generation` for each planned shot, sum the total
   cost, and confirm with the user before spending.
   **Check:** total batch cost is within budget or approved.
5. **Generate with distinct keys.** Call `generate` for each approved shot using a clear,
   shot-specific `idempotencyKey` (for example `"pdp-shoe-hero-1"`, `"pdp-shoe-detail-1"`).
   **Check:** `list_generations` records one entry per planned shot with the product reference.
6. **Audit and revise selectively.** Review outputs for product fidelity, colour accuracy, and
   consistent lighting across the set. To fix one shot without regenerating the rest, call
   `vary_generation` on that shot's record id, verify `drift`, estimate, and call `generate`
   with a new key.

## Decision table

| Need | Approach |
| --- | --- |
| Full gallery for a new SKU | Plan 3–5 distinct shot roles first, then estimate batch |
| Strict product fidelity across shots | Choose a model supporting the reference role and plan with `strategy: "error"` |
| One shot looks off-angle or poorly lit | `vary_generation` on that record id with updated prompt or seed |
| Matching e-commerce white background & shadow | Generate hero/lifestyle, then finish cutouts in `pixerate-image-product-photo` |
| Unbudgeted large batch | Draft low quality or start with hero + 1 detail before expanding |

## Recipes

**Two-shot hero + detail check.** `list_models` → `plan_generation` for hero and detail with
the same product reference → `estimate_generation` for both → `generate` each with distinct
`idempotencyKey`s.

**Single-shot revision.** `list_generations` → `vary_generation` `{ id, rawPrompt: updated }` →
`estimate_generation` → `generate` with a new `idempotencyKey`.

## Pitfalls

- **Letting `nearest` drop the product reference.** Always inspect `adjustments` or plan with
  `strategy: "error"` / `"upgrade"`.
- **Drifting lighting and colour temperature** between prompts: keep one shared lighting and
  palette block across the shoot sheet.
- **Re-generating the whole set** to fix one frame: vary only the failing shot from history.
- **Inventing asset ids:** only pass reference ids supplied by the host or user.

## Tools used

- `list_models`: find models supporting target aspect ratios and reference roles
- `check_generation_style`, `apply_generation_style`: align prompts with house style
- `plan_generation`: validate references and settings without spending
- `estimate_generation`: quote per-shot and total batch cost before running
- `generate`: execute each planned shot with a unique idempotency key
- `list_generations`, `get_generation`: verify recorded shots and references
- `vary_generation`, `recreate_generation`: revise or reproduce one shot from history
