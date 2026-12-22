# -*- coding: utf-8 -*-
"""
Raspberry Pi kamera modülünü (şerit kablolu) rpicam-vid ile okur; sunucu.py kullanır.

Chromium bu kamerayı kendi başına güvenilir açamadığı için görüntü buradan geçer.
Yalnızca en yeni kare saklanır: tarayıcı yavaş kalırsa eski kareler atlanır, gecikme birikmez.
"""
import os
import shutil
import subprocess
import tempfile
import threading
import time

WIDTH, HEIGHT, FPS = 1280, 720, 30
IDLE_STOP_S = 5          # bu süre kare istenmezse kamera bırakılır (başka programlar kullanabilsin)
FIRST_FRAME_S = 6
NEXT_FRAME_S = 3


class PiCamera:
    def __init__(self):
        self._cond = threading.Condition()
        self._proc = None
        self._frame = None
        self._seq = 0
        self._last_request = 0.0
        self._available = None
        self._log = None

    def available(self):
        """rpicam-vid kurulu ve kamera modülü bağlı mı? (USB kameralar sayılmaz.)"""
        if not self._available:
            self._available = self._detect()
        return self._available

    @staticmethod
    def _detect():
        if not (shutil.which("rpicam-vid") and shutil.which("rpicam-hello")):
            return False
        try:
            r = subprocess.run(["rpicam-hello", "--list-cameras"], capture_output=True, text=True, timeout=10)
        except (OSError, subprocess.TimeoutExpired):
            return False
        lines = (r.stdout + r.stderr).splitlines()
        return any(l.strip()[:1].isdigit() and " : " in l and "usb" not in l.lower() for l in lines)

    def _start(self):
        # _cond kilidi altında çağrılır
        self._frame = None
        if self._log:
            self._log.close()
        self._log = tempfile.TemporaryFile()
        self._proc = subprocess.Popen(
            [
                "rpicam-vid", "-t", "0", "-n",
                "--codec", "mjpeg", "--quality", "75",
                "--width", str(WIDTH), "--height", str(HEIGHT), "--framerate", str(FPS),
                "--mode", "2304:1296",  # Camera Module 3'te tam görüş açısı; iki el rahat sığar
                "--flush",              # kareyi bekletmeden gönder
                "-o", "-",
            ],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=self._log,
        )
        threading.Thread(target=self._read, args=(self._proc,), daemon=True).start()
        threading.Thread(target=self._stop_when_idle, args=(self._proc,), daemon=True).start()

    def _read(self, proc):
        buf = bytearray()
        fd = proc.stdout.fileno()
        while True:
            chunk = os.read(fd, 1 << 18)
            if not chunk:
                break
            scan_from = max(0, len(buf) - 1)
            buf += chunk
            # JPEG FF D8 ile başlar, FF D9 ile biter
            while (end := buf.find(b"\xff\xd9", scan_from)) >= 0:
                start = buf.find(b"\xff\xd8", 0, end)
                if start >= 0:
                    with self._cond:
                        self._frame = bytes(buf[start:end + 2])
                        self._seq += 1
                        self._cond.notify_all()
                del buf[:end + 2]
                scan_from = 0
        proc.stdout.close()
        proc.wait()
        with self._cond:
            self._cond.notify_all()

    def _stop_when_idle(self, proc):
        while proc.poll() is None:
            time.sleep(1)
            if time.monotonic() - self._last_request > IDLE_STOP_S:
                self._terminate(proc)

    @staticmethod
    def _terminate(proc):
        proc.terminate()
        try:
            proc.wait(3)
        except subprocess.TimeoutExpired:
            proc.kill()

    def next_frame(self, after):
        """`after` numarasından yeni ilk kareyi (numara, jpeg) verir; gelmezse RuntimeError."""
        with self._cond:
            self._last_request = time.monotonic()
            starting = self._proc is None or self._proc.poll() is not None
            if starting:
                self._start()
            proc = self._proc
            limit = FIRST_FRAME_S if self._frame is None else NEXT_FRAME_S
            self._cond.wait_for(
                lambda: (self._frame is not None and self._seq != after) or proc.poll() is not None, limit
            )
            if self._frame is not None and self._seq != after:
                return self._seq, self._frame
        error = self._error()
        if proc.poll() is None:
            self._terminate(proc)  # açık ama kare vermiyor: sonraki istek kamerayı baştan başlatsın
        raise RuntimeError(error)

    def _error(self):
        self._log.seek(0)
        lines = [l for l in self._log.read().decode("utf-8", "replace").splitlines() if l.strip()]
        errors = [l for l in lines if "error" in l.lower() or "failed" in l.lower()]
        return (errors or lines or ["kare gelmedi"])[-1].strip()[:200]

    def close(self):
        if self._proc and self._proc.poll() is None:
            self._terminate(self._proc)
