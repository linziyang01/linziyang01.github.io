# -*- coding: utf-8 -*-
"""扫描 vault/ 目录，生成 data/files.js（window.VAULT_MANIFEST）。

用法：
    cd applicant
    python tools/build_vault.py

新增/删除/修改 vault/ 下的文件后重新运行本脚本，再提交并 push 到 GitHub，
访问网页的人就能在「文件库」里看到并浏览这些文件。
"""
import datetime
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VAULT_DIR = os.path.join(ROOT, 'vault')
OUT_FILE = os.path.join(ROOT, 'data', 'files.js')

TEXT_MD_EXTS = {'.md', '.markdown'}


def clean_inline_md(text):
    s = re.sub(r'!\[([^\]]*)\]\([^)]*\)', r'\1', text)
    s = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', s)
    s = re.sub(r'[*_`~>#]+', '', s)
    s = re.sub(r'\$([^$]+)\$', r'\1', s)
    return re.sub(r'\s+', ' ', s).strip()


def extract_md_meta(content, fallback):
    lines = content.splitlines()
    title = ''
    excerpt = ''
    in_front = False
    front_done = False
    in_code = False
    for idx, raw in enumerate(lines):
        line = raw.strip()
        if idx == 0 and line == '---':
            in_front = True
            continue
        if in_front:
            if line == '---' or line == '...':
                in_front = False
                front_done = True
            continue
        if line.startswith('```') or line.startswith('~~~'):
            in_code = not in_code
            continue
        if in_code:
            continue
        if not title and line.startswith('#'):
            t = clean_inline_md(line.lstrip('#').strip())
            if t:
                title = t
            continue
        if not excerpt and line and not line.startswith(('#', '!', '>', '<', '|', '---', '***', '```')):
            t = clean_inline_md(line)
            # 跳过纯 LaTeX 公式行
            if t and not t.startswith('\\') and len(t) >= 4:
                excerpt = t[:110] + ('…' if len(t) > 110 else '')
        if title and excerpt:
            break
    return title or fallback, excerpt


def extract_tex_meta(content, fallback):
    m = re.search(r'\\title\{([^}]+)\}', content)
    if m and m.group(1).strip():
        return m.group(1).strip(), 'LaTeX 文档源码与公式预览'
    m = re.search(r'\\section\{([^}]+)\}', content)
    if m and m.group(1).strip():
        return m.group(1).strip(), 'LaTeX 文档源码与公式预览'
    return fallback, 'LaTeX 文档源码与公式预览'


def main():
    files = []
    if os.path.isdir(VAULT_DIR):
        for dirpath, dirnames, filenames in os.walk(VAULT_DIR):
            dirnames[:] = sorted([d for d in dirnames if not d.startswith('.')])
            for fn in sorted(filenames):
                if fn.startswith('.') or fn.startswith('_') or fn == 'Thumbs.db':
                    continue
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, VAULT_DIR).replace('\\', '/')
                d, name = os.path.split(rel)
                ext_with_dot = os.path.splitext(name)[1].lower()
                ext = ext_with_dot.lstrip('.')
                st = os.stat(full)
                mtime = datetime.datetime.fromtimestamp(st.st_mtime).strftime('%Y-%m-%d %H:%M')
                stem = os.path.splitext(name)[0]
                title, excerpt = stem, ''
                if ext_with_dot in TEXT_MD_EXTS or ext_with_dot in ('.txt', '.tex'):
                    try:
                        content = open(full, 'r', encoding='utf-8', errors='replace').read()
                    except Exception:
                        content = ''
                    if ext_with_dot in TEXT_MD_EXTS:
                        title, excerpt = extract_md_meta(content, stem)
                    elif ext_with_dot == '.tex':
                        title, excerpt = extract_tex_meta(content, stem)
                    else:
                        first = next((clean_inline_md(x.strip()) for x in content.splitlines() if x.strip()), '')
                        excerpt = first[:110]
                files.append({
                    'path': rel,
                    'name': name,
                    'dir': d,
                    'ext': ext,
                    'size': st.st_size,
                    'mtime': mtime,
                    'title': title,
                    'excerpt': excerpt,
                })

    manifest = {
        'version': 1,
        'updatedAt': datetime.datetime.now().strftime('%Y-%m-%d %H:%M'),
        'files': files,
    }
    js = (
        '/* 站内文件库索引（由 tools/build_vault.py 自动生成）。\n'
        '   文件实体存放在 vault/ 目录下，随 GitHub Pages 一起部署，所有人可见。 */\n'
        'window.VAULT_MANIFEST = ' + json.dumps(manifest, ensure_ascii=False, indent=2) + ';\n'
    )
    with open(OUT_FILE, 'w', encoding='utf-8', newline='\n') as f:
        f.write(js)

    # 同步提升 index.html 里的 ?v= 版本号，避免 GitHub Pages / 浏览器旧缓存导致访客看不到新文件
    index_path = os.path.join(ROOT, 'index.html')
    if os.path.exists(index_path):
        stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M')
        html = open(index_path, 'r', encoding='utf-8').read()
        html_new = re.sub(r'\?v=\d{8}-\d{2,4}', '?v=' + stamp, html)
        with open(index_path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(html_new)

    print('vault files: %d -> %s (version %s)' % (len(files), os.path.relpath(OUT_FILE, ROOT), stamp))


if __name__ == '__main__':
    main()
