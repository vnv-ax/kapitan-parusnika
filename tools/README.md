# Сборка Babylon.js для игры

Игра по-прежнему не требует сборки: `vendor/babylon.js` лежит в репозитории.
Пересобирать его нужно только при обновлении Babylon.js или новом импорте в `babylon-entry.js`:

    cd tools && npm install && npm run build
