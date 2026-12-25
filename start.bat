@echo off
cd /d "%~dp0"

if not exist "venv\Scripts\python.exe" (
  python -m venv venv
)
call venv\Scripts\activate.bat
python -c "import flask, stripe, pillow_heif, qrcode" 2>nul || pip install -r requirements.txt

if not exist "frontend\node_modules" (
  cd frontend
  call npm install
  cd ..
)

if not exist "frontend\dist\index.html" (
  cd frontend
  call npm run build
  cd ..
)

python app.py
