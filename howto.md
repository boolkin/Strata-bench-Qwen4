# Как мы запустили Qwen4-35B-A3B на Strata — алгоритм и переносимая папка

Дата: 2026-12-06/07  
Машина: RTX 3070 8 ГБ, 30 ГБ RAM, драйвер 595.112.07 (CUDA 13.2), Linux x86_64  
Strata: Terminal 0.2.28 (build 0.1.75.2), движок `strata-q4-lite` 0.1.75.1 cuda13  
Модель: `Qwen4-35B-A3B-UD-IQ4_XS` (Unsloth), 34.7 ГБ  
Итог: ~102 t/s в среднем на universal bench (94–110; короткие ответы 80–88),
64K контекст, KV int8, MTP on, один слот.

---

## 1. Короткий алгоритм

```sh
# 1. Поставить Strata Terminal (без sudo, в ~/.local)
curl -fsSL --connect-timeout 15 --max-time 120 \
  https://github.com/Niko1221/Strata/releases/latest/download/install.sh \
  -o /tmp/strata-install.sh && sh /tmp/strata-install.sh

# 2. Проверить, что Strata видит твои файлы
strata scan /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS --verify size

# 3. Посмотреть план (ничего не скачивает и не запускает)
strata launch --family qwen4-35b-a3b --model UD-IQ4_XS \
  --model-path /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS \
  --data-dir /mnt/EC9F-BCA7/strata-data \
  --context 64k --kv int8 --vision off --parallel 1 --port 8090 --plan

# 4. Запустить (первый старт скачает движок и подготовит модель)
strata launch --family qwen4-35b-a3b --model UD-IQ4_XS \
  --model-path /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS \
  --data-dir /mnt/EC9F-BCA7/strata-data \
  --context 64k --kv int8 --vision off --parallel 1 --port 8090 \
  --yes --no-tui --open

# 5. Статус / остановка
strata launch --status
strata launch --stop
```

У нас это же делает обёртка:

```sh
/mnt/df381853-e84b-434f-bb08-6d4b8e44e792/strata-run.sh
/mnt/df381853-e84b-434f-bb08-6d4b8e44e792/strata-stop.sh
```

Веб-чат и API: http://127.0.0.1:8090/  
OpenAI API: http://127.0.0.1:8090/v1

---

## 2. Что именно произошло при первом запуске

Strata **сама** сделала всё, что нужно. Я не давал команд конвертации — это
автоматика `strata launch`.

1. Скачала движок под карту:
   `strata-q4-lite 0.1.75.1 linux-x86_64-cuda-cuda13` (636 МБ).
2. Проверила целостность исходных файлов (32 ГБ; на exFAT заняло ~20 минут).
3. Сделала 40-блочный trunk-view из shard1.
4. Собрала pack экспертов + tokenizer.
5. Собрала MTP-runtime.
6. Сгенерировала профиль экспертов 40×256.
7. Записала run config и запустила движок + `serve.server`.

Подготовленные файлы легли в data-dir:

```text
/mnt/EC9F-BCA7/strata-data/
├── models/qwen4-35b-a3b/prepared/UD-IQ4_XS/
│   ├── trunk40-UD-IQ4_XS.gguf              ~19 ГБ
│   ├── expert-profile-40x256.bin            81 КБ
│   ├── trunk40-UD-IQ4_XS.gguf.prepared.json
│   └── mtp-rt/                              ~923 МБ
│       ├── dense.bin                        69 МБ
│       ├── experts.bin                     856 МБ
│       ├── dense.txt / experts.txt
│       └── .strata-prepared.json
└── packs/qwen4-35b-a3b-ud-iq4_xs/           ~784 МБ
    ├── dense.bin
    ├── index.txt
    ├── native_experts.txt
    ├── compat-bf16.json
    ├── conversions.json
    └── tokenizer/
```

Исходные файлы не менялись:

```text
/mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS/
├── Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf   20.5 ГБ  (shard1)
├── Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf   11.5 ГБ  (shard2 = PLE)
├── mmproj-qwen4-BF16.gguf                         0.86 ГБ (vision, опционально)
└── mtp-Qwen4-35B-A3B-Q8_0.gguf                    1.9 ГБ  (исходный MTP)
```

---

## 3. Какие команды соответствуют конвертации

Это **не то, что я запускал** — это внутренние шаги Strata, которые она
выполняет сама. Приведены для понимания; вручную их делать не нужно.

### 3.1. Trunk-view (40 блоков)

```sh
TERM="$HOME/.local/share/strata/terminal/0.1.75.2"

python3 "$TERM/tools/qwen4_split_gguf.py" \
  --gguf /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf \
  --out /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/trunk40-UD-IQ4_XS.gguf
```

Что делает: отрезает 41-й MTP-блок, оставляет 40 основных, разделяет слитые
тензоры (`attn_qkv_gate`, `ssm_beta_alpha`, `hc_*_down_inject`) в порядке
llama.cpp. Квантованные байты не пересчитываются — это срезы/перепаковка.

### 3.2. Pack экспертов

```sh
python3 "$TERM/tools/iq_pack.py" \
  --gguf /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/trunk40-UD-IQ4_XS.gguf \
  --out /mnt/EC9F-BCA7/strata-data/packs/qwen4-35b-a3b-ud-iq4_xs \
  --compat-bf16
```

Что делает: собирает экспертов и tokenizer в pack, который читает движок.

### 3.3. MTP-runtime

```sh
python3 "$TERM/tools/mtp_fetch.py" fetch \
  --out /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-bf16 \
  --repo https://huggingface.co/Qwen/Qwen4-35B-A3B/resolve/849378c8db0d4537b7c6731738147378729d8920/

python3 "$TERM/tools/mtp_pack.py" \
  --src /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-bf16 \
  --experts q8_0 \
  --out /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-q8_0.gguf

python3 "$TERM/tools/mtp_rt.py" \
  --gguf /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-q8_0.gguf \
  --out /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-rt
```

Профиль `expert-profile-40x256.bin` Strata генерирует внутренней функцией
`write_uniform_profile` (равномерный 40×256); отдельной CLI-команды для него нет.
Поэтому ручная конвертация — это не одна команда, и проще дать Strata сделать всё
самой.

### 3.4. Почему это не «новая модель»

GGUF — контейнер, но llama.cpp и Strata — разные движки с разной раскладкой
тензоров. Strata перекладывает те же IQ4_XS-байты в свой вид:

- 40-блочный trunk вместо 41 (MTP отдельно);
- раздельные тензоры вместо слитых;
- pack экспертов для своего кэша;
- MTP-runtime в своём формате.

Веса не переквантовываются. Качество — то же, что у IQ4_XS; разница в скорости
даёт движок.

---

## 4. Точная команда запуска

### 4.1. Высокоуровневая (рекомендуемая)

```sh
strata launch --family qwen4-35b-a3b --model UD-IQ4_XS \
  --model-path /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS \
  --data-dir /mnt/EC9F-BCA7/strata-data \
  --context 64k --kv int8 --vision off --parallel 1 \
  --tune skip --access local --port 8090 \
  --yes --no-tui --open
```

### 4.2. Через `strata serve` и run config

```sh
strata serve \
  --profile "$HOME/.local/state/strata/launch/ud-iq4_xs-64k.json" \
  --host 127.0.0.1 --port 8090
```

`strata serve` — это foreground-обёртка: поднимает HTTP/OpenAI/Anthropic API и
веб-чат, а движку передаёт argv. Проверить без запуска:

```sh
strata serve --profile "$HOME/.local/state/strata/launch/ud-iq4_xs-64k.json" --plan
```

### 4.3. Точный argv движка

Именно это запускается под капотом (из `strata serve --plan`):

```text
/home/alwex/.local/share/strata/components/shapes/q4_lite/engine/0.1.75.1-linux-x86_64-cuda-cuda13/strata \
  --serve \
  --pack /mnt/EC9F-BCA7/strata-data/packs/qwen4-35b-a3b-ud-iq4_xs \
  --native /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/trunk40-UD-IQ4_XS.gguf \
  --native-dense-gguf /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/trunk40-UD-IQ4_XS.gguf \
  --ple-gguf /mnt/EC9F-BCA7/_models/Qwen4-35B-A3B-UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf \
  --expert-profile /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/expert-profile-40x256.bin \
  --expert-cache auto \
  --prefill 4096 \
  --vram-reserve-mib 512 \
  --kv int8 \
  --max-context 65536 \
  --kv-resident 16384 \
  --mtp /mnt/EC9F-BCA7/strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/mtp-rt \
  --spec 3 \
  --spec-min-p 0.5
```

Важно: сам бинарник `strata` — это движок, а не HTTP-сервер. HTTP/веб-чат
поднимает `serve.server` (часть Terminal). Поэтому запускать один бинарник
вручную не нужно — используйте `strata serve` или `strata launch`.

---

## 5. Готовая папка для флешки

Сами по себе подготовленные файлы лежат в трёх местах:

- `strata-data/models/qwen4-35b-a3b/prepared/UD-IQ4_XS/` — trunk, profile, mtp-rt;
- `strata-data/packs/qwen4-35b-a3b-ud-iq4_xs/` — pack + tokenizer;
- `_models/Qwen4-35B-A3B-UD-IQ4_XS/…-00002-of-00002.gguf` — PLE (shard2).

**Одна папка `prepared/UD-IQ4_XS` не самодостаточна** — без pack и PLE движок не
запустится. Чтобы получить одну папку, есть сборщик:

```sh
cd /mnt/df381853-e84b-434f-bb08-6d4b8e44e792/strata-qwen4-portable

# только модель (у друга уже есть Strata + движок q4_lite)
./pack-for-friend.sh /media/usb/strata-qwen4

# модель + движок (у друга есть Strata, но нет q4_lite)
./pack-for-friend.sh /media/usb/strata-qwen4 --with-engine

# всё: модель + движок + Terminal; самодостаточно на Linux x86_64 + CUDA13
./pack-for-friend.sh /media/usb/strata-qwen4 --all

# плюс mmproj для картинок (в конфиг не включён)
./pack-for-friend.sh /media/usb/strata-qwen4 --all --with-vision

# проверить место, ничего не копируя
./pack-for-friend.sh /tmp/test --all --dry-run
```

Структура готовой папки:

```text
strata-qwen4/
├── model/
│   ├── prepared/UD-IQ4_XS/       trunk40, expert-profile, mtp-rt
│   ├── pack/                     pack экспертов + tokenizer
│   └── original/                 PLE (shard2) [+ mmproj]
├── engine/                       опционально: q4_lite CUDA13
├── terminal/                     опционально: Strata Terminal + Python
├── config/strata-qwen4.template.json
├── run.sh
├── README.md
└── MANIFEST.txt
```

Размеры: модель ~31.3 ГБ (prepared 19.9 + pack 0.8 + PLE 11.5), с `--all` ~32.7 ГБ.
Нужна флешка 64 ГБ.

### Запуск у друга

```sh
cd strata-qwen4
./run.sh
```

- полный комплект (`--all`) — ничего ставить не нужно, но нужен Linux x86_64 +
  NVIDIA CUDA 13;
- без `engine/terminal` — нужен установленный Strata Terminal и движок
  `q4_lite`;
- `./run.sh --plan` — проверить конфиг без запуска;
- `PORT=8091 ./run.sh` — другой порт;
- остановка — `Ctrl+C`.

`run.sh` подставляет путь папки в `runtime-config.json`, поэтому папку можно
переносить.

### Если у друга другая карта/ОС

Движок `engine/` — linux-x86_64 CUDA 13. Модельные файлы переносимы, движок — нет.
Если у друга Windows/AMD/Mac или другая CUDA, лучше дать ему **исходную папку
GGUF** (33 ГБ) и `strata-run.sh`: Strata сама скачает движок под его карту и
подготовит модель. Это дольше (первый старт), но универсально.

---

## 6. Первый и повторный старт

- Первый старт: скачивание движка 636 МБ + проверка 32 ГБ + подготовка ~23 ГБ.
  На exFAT это заняло ~30 минут.
- Повторный старт: ~15 секунд на загрузку модели.
- Подготовленные файлы (~23 ГБ) можно удалить — Strata пересоберёт их при
  следующем запуске. Но тогда снова будет долгий первый старт.
- Оригинальные 33 ГБ не трогаются.

---

## 7. Что получилось по скорости

Цифры ниже — средние по universal bench: 6 задач, 64K, KV int8, MTP on,
`reasoning_effort=xhigh`, без лимита `max_tokens`. Это реальные one-shot
задачи, а не короткий ответ на 400 токенов, поэтому диапазон шире.

| Профиль | Средний decode | Диапазон | Проверок | Токенов | Время |
|---|---:|---:|---:|---:|---:|
| IQ4_XS | **102.1 t/s** | 94–110 | 18 | 190 137 | 31.5 мин |
| Compact q4lite | 62.1 t/s | 54–76 | 14 | 417 957 | 111.7 мин |
| Balanced q4lite | 30.2 t/s | 27–35 | 7 | 68 926 | 37.6 мин |

Всего по 39 проверкам: **677 020 токенов**, **180.7 минут**, в среднем
**4.6 минуты** и **17 359 токенов** на задачу. Короткие ответы на 400 токенов
дают ~80–88 t/s; длинные code-задачи с MTP — 95–110 t/s.

Prefill 6404 токена холодными: 2218 t/s с `--prefill 4096`, 2669 t/s с
`--prefill auto`. Ресурсы: VRAM упирается в 8 ГБ, RAM — около 24 из 30.3 ГБ,
один слот.

---

## 8. Ограничения и советы

- Конфиг рассчитан на 8 ГБ VRAM / 30 ГБ RAM, 64K, один слот. На другой карте
  лучше `strata launch` с авто-подбором.
- Это text-only сборка (`--vision off`); mmproj можно добавить отдельно, но
  нужен vision-reader и настройка.
- Подготовленные файлы — не универсальный GGUF для llama.cpp; не переименовывайте
  и не смешивайте с другими моделями.
- Если не хватает VRAM: `--mtp off` (−1 ГБ), `--context 32k`, `--kv q4_0`;
  если не хватает RAM — квант поменьше (UD-IQ3_XXS / Strata Compact).
- Для тюнинга: `STRATA_TUNE=quick ./strata-run.sh` (~20 минут), потом снова
  замерить.

---

## 9. Файлы

- `strata-howto.md` — этот документ: алгоритм, конвертация, запуск, ограничения.
- `strata-qwen4-portable/` — сборщик переносимой папки (в исходном проекте):
  `pack-for-friend.sh`, `run.sh`, шаблон конфига и `README.md`.
- `index.html` — общий HTML-отчёт universal bench (этот сайт): игры, чаты,
  рассуждения, промпты и цифры по профилям.
