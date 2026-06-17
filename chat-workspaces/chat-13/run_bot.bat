
@echo off
chcp 65001 >nul
title 🤖 Telegram Gemini Bot

echo ┌──────────────────────────────────────────┐
echo │   Telegram Bot + Google Gemini           │
echo │   Запуск бота                            │
echo └──────────────────────────────────────────┘
echo.

:: Проверяем наличие Python
where python >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Python не найден! Установите Python с сайта python.org
    echo    Не забудьте добавить Python в PATH при установке!
    pause
    exit /b 1
)

:: Проверяем наличие файла .env
if not exist ".env" (
    echo ⚠️ Файл .env не найден!
    echo    Создаю файл .env из шаблона...
    echo TELEGRAM_BOT_TOKEN=ваш_токен_сюда > .env
    echo GEMINI_API_KEY=ваш_ключ_сюда >> .env
    echo.
    echo 📝 Отредактируйте файл .env и вставьте свои токены!
    echo    После редактирования запустите батник снова.
    pause
    exit /b 1
)

:: Проверяем наличие виртуального окружения
if not exist "venv" (
    echo 📦 Создаю виртуальное окружение...
    python -m venv venv
    if %errorlevel% neq 0 (
        echo ❌ Ошибка создания виртуального окружения
        pause
        exit /b 1
    )
)

:: Активируем виртуальное окружение
echo 🔄 Активирую виртуальное окружение...
call venv\Scripts\activate.bat

:: Устанавливаем/обновляем зависимости
echo 📦 Устанавливаю зависимости...
pip install -r requirements.txt --quiet
if %errorlevel% neq 0 (
    echo ❌ Ошибка установки зависимостей
    pause
    exit /b 1
)

:: Запускаем бота
echo.
echo ✅ Готово! Запускаю бота...
echo.
python main.py

:: Если бот завершился с ошибкой, держим консоль открытой
if %errorlevel% neq 0 (
    echo.
    echo ❌ Бот завершился с ошибкой (код: %errorlevel%)
    pause
)
