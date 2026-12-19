# Сообщить об уязвимости

В репозитории нет исполняемого приложения: это учебные документы курса и проверка
содержимого в [GitHub Actions](.github/workflows/check.yml). Уязвимостью здесь
считается, например:

- инструкция, которая приводит ученика к утечке секрета, токена или личных данных
  в Git, сообщение агенту или URL;
- ссылка, которая ведет на чужой или подмененный ресурс вместо страницы курса;
- workflow или скрипт проверки, которые получают больше прав, чем чтение репозитория.

Сообщите через [приватную форму GitHub][report]. Укажите файл и строку или шаг
инструкции, что произошло и как это повторить. Подробности не публикуйте до
исправления. Секреты и личные данные из прикладываемых примеров удалите.

Ответ и обсуждение исправления идут в том же приватном отчете. Исправление попадает
в `main`. Ветки `course/example/*` хранят зафиксированный разобранный пример курса,
их меняют только отдельной задачей сопровождения.

## Сроки и поддерживаемые версии

Поддерживается только актуальная `main`: отдельных релизных версий у учебного комплекта нет. Мы стараемся подтвердить получение отчета в течение 7 дней и дать план исправления в течение 30 дней.

## Reporting a vulnerability (English summary)

Please report a vulnerability privately through the GitHub security advisory form, not in a public issue. Include the affected file and the steps to reproduce it. We aim to acknowledge a report within 7 days and to publish a fix within 30 days; coordinated disclosure happens in the same private advisory, and only `main` is supported.

[report]: https://github.com/apolenkov/ai-pdlc-learning-stage-1/security/advisories/new
