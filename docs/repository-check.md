# Проверка репозитория

Ученику Node.js не нужен. Проверка нужна сопровождающему: она подтверждает, что материалы говорят то, что обещает [README](../README.md). [Workflow `check`](../.github/workflows/check.yml) запускает [скрипт без зависимостей](../.github/scripts/check-course.ts) и его [тесты](../.github/scripts/check-course.test.ts) на каждом PR в `main` и раз в неделю:

- в `main` упражнение не решено: в `specification.md` четыре сценария и открытый вопрос;
- ветки `course/example/*` совпадают с таблицей из раздела [Разобранный пример](../README.md#разобранный-пример). На шаге 1 в ветке пять сценариев и правило очистки, на шаге 2 восемь сценариев, на шаге 3 change OpenSpec без `specification.md`. Папки `intents/` нет ни в одной;
- относительные ссылки и якоря ведут на существующие файлы и заголовки, внешние ссылки и якоря на страницах курса открываются.

Локально из корня репозитория (Node.js 24.2 или новее, CI использует 26):

```sh
node --test .github/scripts/check-course.test.ts
node .github/scripts/check-course.ts --online
```

Без `--online` скрипт не обращается к сети. Ветки примера он читает из `origin/course/example/*`: если их нет, выполните `git fetch origin`.
