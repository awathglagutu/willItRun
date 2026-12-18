@echo off
rem Starts Will It Run? and opens it in your browser. Close this window to stop it.
cd /d "%~dp0"
python -c "import psutil" 2>nul || python -m pip install psutil
python app.py
pause
