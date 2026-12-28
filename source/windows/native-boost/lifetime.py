"""Lifetime of one loopback host. Browser processes are started outside its job."""
import base64
import ctypes
import hashlib
import os
import re
import threading
import time
from ctypes import wintypes as wt

GRACE = 7
STARTUP = 90


class Family:
    """The server is the sole handle owner. The kernel also cleans up on a crash."""
    def __init__(self, parents):
        self.parents = []
        if os.name != 'nt':
            return
        k = self.k = ctypes.WinDLL('kernel32', use_last_error=True)
        k.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
        k.OpenProcess.restype = wt.HANDLE
        k.WaitForSingleObject.argtypes = [wt.HANDLE, wt.DWORD]
        for pid in parents:
            self.parents.append(k.OpenProcess(0x100000, False, pid))  # SYNCHRONIZE only
        k.CreateJobObjectW.restype = wt.HANDLE
        k.SetInformationJobObject.argtypes = [wt.HANDLE, ctypes.c_int, wt.LPVOID, wt.DWORD]
        k.AssignProcessToJobObject.argtypes = [wt.HANDLE, wt.HANDLE]
        k.GetCurrentProcess.restype = wt.HANDLE
        self.job = k.CreateJobObjectW(None, None)  # unnamed, non-inheritable
        if not self.job:
            raise ctypes.WinError(ctypes.get_last_error())
        # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, Windows x64 ABI.
        class Limits(ctypes.Structure):
            _fields_ = [('time', ctypes.c_int64 * 2), ('flags', wt.DWORD),
                        ('rest', ctypes.c_byte * 124)]
        limits = Limits(flags=0x2000)  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not k.SetInformationJobObject(self.job, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            raise ctypes.WinError(ctypes.get_last_error())
        if not k.AssignProcessToJobObject(self.job, k.GetCurrentProcess()):
            raise ctypes.WinError(ctypes.get_last_error())
        # Do not close the job manually: it includes this process until OS exit.

    def lost_launcher(self):
        return any(not h or self.k.WaitForSingleObject(h, 0) != 258 for h in self.parents)


class Lifetime:
    def __init__(self, server, parents, cancel):
        self.server = server
        self.family = Family(parents)
        self.cancel = cancel
        self.lock = threading.Lock()
        self.tabs = {}
        self.departed = {}
        self.deadline = time.monotonic() + STARTUP
        self.stopping = False

    def navigating(self):
        with self.lock:
            if not self.tabs:
                self.deadline = max(self.deadline, time.monotonic() + GRACE)

    def connect(self, handler, tab):
        # The bridge checks Host first. Reject missing or cross-origin upgrades.
        h = handler.headers
        key = h.get('Sec-WebSocket-Key', '')
        if (h.get('Origin') != 'http://' + h['Host'] or
                h.get('Upgrade', '').lower() != 'websocket' or
                'upgrade' not in h.get('Connection', '').lower().split(', ') or
                h.get('Sec-WebSocket-Version') != '13' or
                not re.fullmatch(r'[A-Za-z0-9+/]{22}==', key) or
                not re.fullmatch(r'[a-f0-9]{32}', tab)):
            return handler.response(403, {'error': 'Invalid tab connection'})
        handler.close_connection = True
        with self.lock:
            if self.stopping:
                return handler.response(503, {'error': 'Host stopping'})
            self.tabs[tab] = handler
            self.departed.pop(tab, None)
        try:
            digest = hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()
            handler.send_response(101)
            handler.send_header('Upgrade', 'websocket')
            handler.send_header('Connection', 'Upgrade')
            handler.send_header('Sec-WebSocket-Accept', base64.b64encode(digest).decode())
            handler.end_headers()
            # No JavaScript heartbeats: throttled background tabs stay connected.
            # Only masked control frames are accepted. EOF also catches a crash.
            while True:
                head = handler.rfile.read(2)
                if len(head) != 2:
                    break
                op, n = head
                if op not in (0x88, 0x89, 0x8a) or not 128 <= n <= 253:
                    handler.wfile.write(b'\x88\x02\x03\xea')
                    break
                mask = handler.rfile.read(4)
                data = handler.rfile.read(n - 128)
                if len(mask) != 4 or len(data) != n - 128:
                    break
                if op == 0x88:
                    handler.wfile.write(b'\x88\x00')
                    break
                if op == 0x89:
                    handler.wfile.write(bytes([0x8a, len(data)]) +
                                        bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
        except OSError:
            pass
        finally:
            with self.lock:
                if self.tabs.get(tab) is handler:
                    del self.tabs[tab]
                    self.departed[tab] = time.monotonic() + GRACE
                    if not self.tabs:
                        self.deadline = self.departed[tab]

    def watch(self):
        while True:
            time.sleep(.25)
            with self.lock:
                now = time.monotonic()
                if self.family.lost_launcher() or (not self.tabs and now >= self.deadline):
                    self.stopping = True
                    break
                gone = [tab for tab, due in self.departed.items() if due <= now]
                for tab in gone:
                    del self.departed[tab]
            for tab in gone:
                threading.Thread(target=self.cancel, args=(tab,), daemon=True).start()
        # Bound shutdown even when an engine is stuck holding a lock in atexit.
        fallback = threading.Timer(3, os._exit, (0,))
        fallback.daemon = True
        fallback.start()
        self.server.shutdown()

    def serve(self):
        self.server.lifetime = self
        threading.Thread(target=self.watch, daemon=True).start()
        try:
            self.server.serve_forever(.2)
        finally:
            self.server.server_close()
            self.cancel(None)
