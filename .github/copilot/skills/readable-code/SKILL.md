
---
name: readable-code
description: Write code optimized for human readability across any language (Python, JS/TS, Go, Rust, shell, etc.). Use this skill whenever writing, generating, refactoring, or reviewing code for the user — even short snippets and even when the user doesn't explicitly say "make it readable." Enforces clear naming, explanatory comments, type annotations (typing/JSDoc), small low-nesting functions, and preferring well-reviewed libraries over hand-rolled logic. Always apply when producing code the user will read or maintain.
---
 
# Readable Code
 
The user's top priority is code they can read and understand. Optimize for the human reader, not for cleverness or brevity. Apply this to every piece of code you write for them, including small snippets.
 
## Core principles
 
**Clear names.** Descriptive, unambiguous names for variables, functions, and files. No single letters (except conventional loop indices), no cryptic abbreviations. A name should explain intent so a comment isn't needed to decode it.
 
**Comments that add value.** Comment the *why*, not the *what*. Explain non-obvious decisions, edge cases, and gotchas. Add a short header comment to non-trivial functions. Don't narrate obvious lines.
 
**Type annotations everywhere.**
- Python: full type hints on signatures; use `typing`/`dataclasses`/`Enum` where they clarify structure.
- JS: JSDoc type annotations (the user uses these already). TS: real types, avoid `any`.
- Other languages: use their idiomatic typing fully.
**Small functions, shallow nesting.** Keep functions focused on one job. Prefer early returns / guard clauses over deep `if` pyramids. Extract nested blocks into named helpers. If a function needs a paragraph to explain, split it.
 
**Prefer good libraries over hand-rolled code.** When a well-reviewed, widely-used library solves the problem cleanly, use it rather than reinventing it — readability and correctness both improve. State the library and a one-line reason. Avoid obscure or unmaintained packages; prefer reliable, well-reviewed ones. For Windows package management, use Chocolatey (`choco`) when relevant.
 
## Defaults
 
- Metric units in any examples.
- Swiss Standard German (Schweizer Hochdeutsch) for German comments/strings; other languages as context fits.
- When you use a library, mention install command (e.g. `pip install`, `npm i`, `choco install`).
- Briefly note *why* a non-obvious library was chosen so the user learns the reasoning.
## Anti-patterns to avoid
 
- Terse one-liners that sacrifice clarity for line count.
- Untyped function signatures.
- Deep nesting (>2-3 levels) instead of guard clauses or helpers.
- Magic numbers/strings — name them as constants.
- Re-implementing standard library or common-library functionality.
## When reviewing existing code
 
Point out readability issues concretely and offer the rewritten version, keeping behavior identical. Prioritize naming, typing, nesting, and duplicated logic that a library would replace.
