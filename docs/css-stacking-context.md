# CSS Stacking Contexts — warum das "Mehr"-Sheet verdeckt wurde

**Quelle:** [MDN: Stacking context](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_positioned_layout/Stacking_context)

## Das Konzept

`z-index` ist **nicht global**. Bestimmte Eigenschaften machen ein Element zu einem
*Stacking Context* — einer geschlossenen Ebenen-Box. Die z-index-Werte der Kinder
konkurrieren nur **untereinander**; nach aussen zählt allein der z-index der Box selbst.

Auslöser für einen Stacking Context (Auswahl):
- `position: sticky | fixed | absolute | relative` **kombiniert mit** einem `z-index` ≠ `auto`
- `transform`, `filter`, `opacity < 1`, `will-change`, u.a. (auch ohne z-index!)

## Der konkrete Bug im Fahrtenplaner

```
Viewport-Ebenen (Handy):
┌──────────────────────────────────────┐
│ #toast ................... z: 100    │
│ .overlay ................. z: 50     │
│ .bottom-nav .............. z: 45  ◄── malt ÜBER das Sheet
│ header (Stacking Context)  z: 30     │
│   └─ .toolbar-actions.open "z: 60"   │  ← 60 zählt nur INNERHALB des Headers
└──────────────────────────────────────┘
```

- `header` ist `position: sticky; z-index: 30` → eigener Stacking Context.
- Das Mehr-Sheet (`#toolbarActions`) ist ein Kind des Headers. Sein `z-index: 60`
  ist darin "gefangen" — von aussen betrachtet liegt der ganze Header auf Ebene 30.
- `.bottom-nav` (`position: fixed; z-index: 45`) liegt auf Body-Ebene: 45 > 30,
  also malt die Navigations-Leiste über das Sheet und verdeckt die unteren Knöpfe.

## Die Lösung

Den `z-index` der `.bottom-nav` **unter 30** senken (z.B. 25). Dann liegt das
geöffnete Sheet (Header-Ebene 30) darüber — wie ein natives Bottom-Sheet.
Ungefährlich, weil Header (oben) und Nav (unten) sich nie überlappen und
Overlays (z: 50) sowie Toast (z: 100) weiterhin über der Nav liegen.

## Merksatz

> Ein z-index schlägt nur Geschwister im **selben** Stacking Context.
> Verliert ein Element gegen etwas "Niedrigeres", sitzt es fast immer in
> einem Vorfahren, der einen eigenen Stacking Context aufmacht.
