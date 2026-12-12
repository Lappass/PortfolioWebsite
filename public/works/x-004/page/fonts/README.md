# Sniff & Snitch page fonts

Latin subsets (WOFF) of three fonts used by the Sniff & Snitch creative work sample, so the
game's page matches it. All three are under the SIL Open Font License 1.1
(https://openfontlicense.org).

- IM Fell English (`IMFeENrm28P`), by Igino Marini: section headings.
- Alkatra Bold, Copyright 2022 The Alkatra Project Authors (https://github.com/suman51284/Alkatra): the controls card's title and keys.
- Karla Regular, by Jonny Pinhorn: the controls card's labels.

Subset with `python -m fontTools.subset <font>.ttf --unicodes="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2026,U+00B0" --flavor=woff --layout-features='*'`.
