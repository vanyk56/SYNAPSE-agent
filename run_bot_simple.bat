
@echo off
chcp 65001 >nul
title 🤖 Telegram Gemini Bot

echo ┌──────────────────────────────────────────┐
echo │   Telegram Bot + Google Gemini           │
echo │   Быстрый запуск                         │
echo └──────────────────────────────────────────┘
echo.

:: Проверяем Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Python не найден! Установите Python.
    pause
    exit /b 1
)

:: Проверяем .env
if not exist ".env" (
    echo ⚠️ Файл .env не найден!
    echo    Скачайте или создайте его с вашими токенами.
    pause
    exit /b 1
)

:: Установка зависимостей (если ещё не установлены)
pip install -r requirements.txt --quiet

:: Запуск
echo ✅ Запускаю...
python main.py
pause
