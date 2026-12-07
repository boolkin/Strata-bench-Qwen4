# Strata — Qwen4-35B-A3B на RTX 3070 8 ГБ

Статический отчёт по universal one-shot bench: 6 задач, 3 профиля Strata,
39 проверок. Главная страница — `index.html`.

## Сетап

Всё снято на одной машине, без распределённого запуска.

### Железо

- GPU: NVIDIA GeForce RTX 3070, 8 ГБ VRAM (GA104, sm_86), один слот.
- CPU: AMD Ryzen 9 5950X, 16 ядер / 32 потока.
- RAM: 30.3 ГБ (в bench занято ~24 ГБ), swap 8 ГБ.
- Диск: exFAT `/dev/nvme0n1p6` → `/mnt/EC9F-BCA7` — исходные GGUF и
  подготовленные данные Strata.

### Система

- Ubuntu 26.04.1 LTS, ядро 7.0.0-44-generic, Linux x86_64.
- NVIDIA driver 595.112.07, CUDA 13.2.

### Софт

- Strata Terminal 0.2.28 (build 0.1.75.2).
- Движок `strata-q4-lite` 0.1.75.1, сборка `linux-x86_64-cuda-cuda13`
  (636 МБ).
- Веб-чат: `http://127.0.0.1:8090/`, OpenAI API:
  `http://127.0.0.1:8090/v1`.
- Запуск: `strata launch ... --context 64k --kv int8 --vision off
  --parallel 1 --port 8090 --tune skip --access local --yes --no-tui`.

### Модели

| Профиль | Сборка | Эксперты | Примечание |
|---|---|---:|---|
| 1 | Qwen4-35B-A3B-UD-IQ4_XS (Unsloth, 34.7 ГБ), сконвертирована в native q4exp | — | shard1 20.5 ГБ + PLE shard2 11.5 ГБ |
| 3 | Compact q4lite, официальная `.strata` | 8.6 ГБ | S1.5/S2_E8P, PLE Q4 |
| 4 | Balanced q4lite, официальная `.strata` | 19.5 ГБ | рассчитана на карту ~24 ГБ VRAM |

MTP: `mtp-Qwen4-35B-A3B-Q8_0` (1.9 ГБ), MTP-runtime включён.

### Параметры движка (профиль 1, IQ4_XS)

```text
strata --serve
  --pack .../packs/qwen4-35b-a3b-ud-iq4_xs
  --native .../trunk40-UD-IQ4_XS.gguf
  --ple-gguf ...-00002-of-00002.gguf
  --expert-profile .../expert-profile-40x256.bin
  --expert-cache auto --prefill 4096 --vram-reserve-mib 512
  --kv int8 --max-context 65536 --kv-resident 16384
  --mtp .../mtp-rt --spec 3 --spec-min-p 0.5
```

### Условия bench

- 64K контекст (65536), KV int8, MTP on, 1 слот, `reasoning_effort=xhigh`.
- Sampling: temperature 0.6, top_p 0.95, top_k 20, `max_tokens` не
  ограничен.
- Seed передаётся в каждом запросе: 10101–10103, 20201–20203,
  30301–30303, 40401–40403, 50501–50503, 60601–60603.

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
