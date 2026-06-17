
import os
from dotenv import load_dotenv

load_dotenv()

# Токен вашего Telegram бота
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")

# API ключ Google Gemini
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
