# Strata — Qwen4-35B-A3B на RTX 3070 8 ГБ

Статический отчёт по universal one-shot bench: 6 задач, 3 профиля Strata,
39 проверок. Главная страница — `index.html`.

## Что внутри

- `index.html` — сводка: скорость, pass/warn/fail, токены, время, таблица всех проверок.
- `prompts.html` / `prompts/` — точные промпты всех задач.
- `howto.html` / `howto.md` — как подготовить модель и запустить Strata.
- `jobs/<id>/` — каждая проверка: `game.html`, `chat.txt`, `reasoning.txt`, скриншоты, `meta.json`.
- `assets/` — стили и сортировка таблиц.

## Как опубликовать на GitHub Pages

```bash
git init
git add .
git commit -m "Strata Qwen4 bench report"
git branch -M main
git remote add origin git@github.com:USER/REPO.git
git push -u origin main
```

В GitHub: Settings → Pages → Build and deployment → Deploy from a branch →
`main` / `/ (root)`. Сайт откроется по адресу
`https://USER.github.io/REPO/`.

## Условия теста

- Qwen4-35B-A3B, RTX 3070 8 ГБ, 30 ГБ RAM, Linux.
- 64K контекст, KV int8, MTP on, `reasoning_effort=xhigh`,
  без лимита `max_tokens`.
- Фиксированные seed'ы: 10101–10103, 20201–20203, 30301–30303,
  40401–40403, 50501–50503, 60601–60603.
- Профили: IQ4_XS (нативный q4exp), Compact q4lite, Balanced q4lite.
- Все игры — one-shot ответы модели. Вручную исправлен только breakout
  s50501 (промпт «шар пролетает сквозь кирпичи. почини»).

## Оговорки

- Auto-verdict — эвристика. Геймплейные баги отмечены вручную.
- Compact — низкобитный tier (8.6 ГБ экспертов, S1.5/S2_E8P), а не
  «та же модель, только меньше». Сравнение с IQ4_XS нужно читать с
  поправкой на tier.
- Balanced проверен одним seed'ом на задачу (танки — два seed'а).
