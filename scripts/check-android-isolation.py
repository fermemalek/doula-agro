"""Fail closed on accidentally packaged production URL or publishable key."""
import json
import re
import sys
import zipfile
from pathlib import Path

target = Path(sys.argv[1])
marker = b"https://ag-android-recipe.invalid"
key = b"sb_publishable_fictitious"
forbidden_url = b"https://krmvdahejfczrziobesi.supabase.co"
forbidden_key = re.compile(rb"sb_publishable_(?!fictitious)[a-zA-Z0-9_-]{20,}")
if target.is_dir():
    entries = [(str(f.relative_to(target)), f.read_bytes()) for f in target.rglob("*") if f.is_file() and f.suffix in {".js", ".html", ".json"}]
else:
    with zipfile.ZipFile(target) as z:
        assert z.testzip() is None, "APK ZIP CRC failure"
        assert not any("google-services.json" in n for n in z.namelist()), "Google services file packaged"
        entries = [(n, z.read(n)) for n in z.namelist() if n.startswith("assets/public/") and n.endswith((".js", ".html", ".json"))]
        cfg = z.read("assets/capacitor.config.json")
        assert json.loads(cfg).get("android", {}).get("webContentsDebuggingEnabled") is True, "WebView debugging absent from test-only config"
assert entries, "No Web assets"
assert any(marker in b for _, b in entries), "Isolated endpoint absent"
assert any(key in b for _, b in entries), "Fictitious key absent"
for name, b in entries:
    assert forbidden_url not in b and not forbidden_key.search(b), f"Production config in {name}"
assert any(b"MODE RECETTE ISOL" in b for _, b in entries), "Isolated fixture UI absent"
print("PASS isolated endpoint + fictitious key + fixture mode, no production URL/key", target.name)
