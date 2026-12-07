---
name: design-md
description: >-
  Author, validate, lint, diff, and export machine-readable + editorial DESIGN.md
  design system specifications following Google Labs' official DESIGN.md format
  (google-labs-code/design.md). Use whenever creating, updating, or auditing a
  project's DESIGN.md file, design token YAML frontmatter/blocks, WCAG contrast
  pairings, canonical 10-section order, or Tailwind v4 / W3C DTCG token exports.
license: Apache-2.0
metadata:
  author: Google Labs
  upstream: https://github.com/google-labs-code/design.md
---

# DESIGN.md — Google Labs Design System Specification

A `DESIGN.md` file combines **machine-readable YAML design tokens** (YAML frontmatter and/or interleaved `yaml` code blocks) with **human-readable design rationale & editorial prose** across 10 canonical `##` sections so every AI coding agent, human designer, and downstream tool shares an exact, persistent source of truth.

## Authoritative Local References in This Skill Directory

Read these files before creating or updating `DESIGN.md`:

1. **[docs/spec.md](docs/spec.md)** — Full normative `DESIGN.md` format specification (`colors`, `typography`, `rounded`, `spacing`, `motion`, `components`, `{path.to.token}` references, and `@path` external references).
2. **[PHILOSOPHY.md](PHILOSOPHY.md)** — Why concrete domain references, crisp editorial prose, and intentional negative constraints (`Do's and Don'ts`) carry more signal than generic adjectives.
3. **[README.md](README.md)** — CLI usage (`lint`, `diff`, `export --format css-tailwind | dtcg | json-tailwind`, `spec`) and the 11 linter rules (`broken-ref`, `missing-primary`, `contrast-ratio`, `orphaned-tokens`, `token-summary`, `missing-sections`, `missing-typography`, `section-order`, `unknown-key`, `token-like-ignored`, `omitted-rules`).
4. **[references/spec-config.yaml](references/spec-config.yaml)** — Exact machine-enforced section names, aliases, and valid component properties.
5. **Reference Examples**:
   - [examples/atmospheric-glass/DESIGN.md](examples/atmospheric-glass/DESIGN.md)
   - [examples/paws-and-paths/DESIGN.md](examples/paws-and-paths/DESIGN.md)
   - [examples/totality-festival/DESIGN.md](examples/totality-festival/DESIGN.md)
   - [references/ALPINE_OBSERVATORY.md](references/ALPINE_OBSERVATORY.md)
   - [references/MERIDIAN.md](references/MERIDIAN.md)

## Canonical Section Order (Strict)

Sections present in `DESIGN.md` must appear in this exact order (`##` headings):

1. `## Overview` (alias: `## Brand & Style`)
2. `## Colors`
3. `## Typography`
4. `## Layout` (alias: `## Layout & Spacing`)
5. `## Elevation & Depth` (alias: `## Elevation`)
6. `## Shapes`
7. `## Motion & Micro-interaction` (aliases: `## Motion & Micro-interactions`, `## Motion`)
8. `## Voice & Content Strategy`
9. `## Components`
10. `## Do's and Don'ts`

*(Additional domain-specific sections such as Data Visualization, Accessibility Contracts, or Agent Prompt Guides may follow or live as `###` subsections without violating `section-order`.)*

## Critical Linter Guardrails

- **No duplicate top-level YAML keys**: Define `colors`, `typography`, `rounded`, `spacing`, `motion`, and `components` once (either all in YAML frontmatter or each once in its respective section).
- **WCAG 2.1 AA Contrast (`>= 4.5:1`)**: Every `components.<name>` entry that defines both `backgroundColor` and `textColor` is checked for `>= 4.5:1` sRGB contrast (`contrast-ratio` rule).
- **Zero broken or orphaned tokens**: Every `{colors.*}`, `{typography.*}`, `{rounded.*}`, and `{spacing.*}` reference must resolve (`broken-ref`), and every defined color token should be referenced by at least one component or documented role (`orphaned-tokens`).
- **Valid component properties**: Prefer standard keys (`backgroundColor`, `textColor`, `typography`, `rounded`, `padding`, `size`, `height`, `width`), expressing hover/active/focus variants as sibling component entries (`button-primary`, `button-primary-hover`).
