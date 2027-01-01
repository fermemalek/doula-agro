#!/usr/bin/env python3
"""One diagnostic after a failed guarded role03. Never print raw UI or ADB output."""
import re, subprocess, tempfile, pathlib, xml.etree.ElementTree as ET, secrets

PKG = 'com.fermemalek.doulaagro.test'
LABELS = {
 'sandbox': 'SANDBOX',
 'engineer_sign_in': 'Ingénieur Test (Zeinab fictive — AR)',
 'engineer_title_ar': 'فضاء المهندس',
 'engineer_title_fr': 'Espace ingénieur',
 'recommendations_ar': 'التوصيات',
 'engineer_recommendations_ar': 'توصيات المهندس',
 'recommendations_fr': 'Recommandations',
 'loading': 'Chargement…',
 'generic_error': 'Une erreur est survenue lors de l’affichage',
 'generic_error_ascii': "Une erreur est survenue lors de l'affichage",
 'login_title': 'Doula Agro',
 'admin_home': 'Doula Agro — Accueil',
}

def adb(*args, timeout=12):
    return subprocess.run(['adb', *args], check=True, capture_output=True, timeout=timeout).stdout

def focused():
    # Only compare focused component package, never emit dumpsys.
    out = adb('shell','dumpsys','activity','activities').decode('utf-8','replace')
    matches = re.findall(r'(?:topResumedActivity|mResumedActivity)\s*[:=][^\n]*?\s([\w.]+)/(?:[\w.$]+)', out)
    return bool(matches) and set(matches) == {PKG}

def summarize(raw):
    if len(raw) > 1024*1024 or b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('invalid hierarchy')
    root = ET.fromstring(raw)
    if root.tag != 'hierarchy': raise ValueError('invalid root')
    nodes = [n for n in root.iter('node') if n.attrib.get('package') == PKG]
    if not nodes: raise ValueError('TEST package node absent')
    result = []
    for key, label in LABELS.items():
        # Exact static attribute only; don't emit other labels, coordinates, IDs or values.
        text = sum(n.attrib.get('text') == label for n in nodes)
        desc = sum(n.attrib.get('content-desc') == label for n in nodes)
        result.append(f'{key}: text={text} desc={desc}')
    return result

def main():
    device = '/sdcard/Download/isolated-engineer-' + secrets.token_hex(8) + '.xml'
    try:
        if not focused():
            print('DIAG: HOLD — foreground package non confirmé.')
            return 1
        with tempfile.TemporaryDirectory(prefix='isolated-engineer-') as tmp:
            dest = pathlib.Path(tmp)/'ui.xml'
            adb('shell','uiautomator','dump',device, timeout=15)
            adb('pull',device,str(dest), timeout=10)
            if not focused() or dest.stat().st_size > 1024*1024:
                raise ValueError('scope or size')
            for line in summarize(dest.read_bytes()): print(line)
            print('DIAG: empreinte UI statique uniquement; aucune assertion assouplie.')
        return 0
    except Exception:
        print('DIAG: HOLD — capture indisponible ou hors périmètre; aucun contenu brut journalisé.')
        return 1
    finally:
        try: adb('shell','rm','-f',device,timeout=8)
        except Exception: print('DIAG: nettoyage appareil non confirmé; ne pas réutiliser émulateur.')

if __name__ == '__main__':
    raise SystemExit(main())
