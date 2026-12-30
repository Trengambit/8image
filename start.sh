#!/bin/bash
cd "$(dirname "$0")"

if [ ! -f "venv/bin/activate" ]; then
  python3 -m venv venv
fi
source venv/bin/activate
python -c "import flask, stripe, pillow_heif, qrcode" 2>/dev/null || pip install -r requirements.txt

if [ ! -d "frontend/node_modules" ]; then
  cd frontend && npm install && cd ..
fi

if [ ! -f "frontend/dist/index.html" ]; then
  cd frontend && npm run build && cd ..
fi

python app.py
