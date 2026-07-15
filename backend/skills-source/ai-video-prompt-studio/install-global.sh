#!/usr/bin/env bash
# install-global.sh — 把本团队装到全局 ~/.claude（仅装该进全局的部分）
# 用法：在解压后的 ai-video-prompt-studio 目录里运行  bash install-global.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.claude"

if [ ! -d "$HERE/.claude/skills" ]; then
  echo "✗ 没找到 $HERE/.claude/skills —— 请在解压后的 ai-video-prompt-studio 目录里运行本脚本。"
  exit 1
fi

mkdir -p "$DEST/skills"

echo "→ 安装技能到 $DEST/skills/"
for d in "$HERE"/.claude/skills/*/; do
  name="$(basename "$d")"
  if [ -e "$DEST/skills/$name" ]; then
    echo "  ! 已存在同名技能 $name —— 覆盖（旧的会被替换）"
    rm -rf "$DEST/skills/$name"
  fi
  cp -r "$d" "$DEST/skills/$name"
  echo "  ✓ $name"
done

echo
echo "完成（本套系统不含 agent，只有技能）。下一步："
echo "  1. 重启 Claude Code 会话。给出剧本时 style-direction 与 storyboard-team 会自动触发。"
echo "  2. CLAUDE.md 没有装到全局（它是项目宪法）。开新片时把它拷进该项目根目录："
echo "       cp \"$HERE/CLAUDE.md\" /你的新片目录/CLAUDE.md"
echo "  3. 项目产出（brief/ assets/ script/ shots/）属于具体某部片，未装全局。"
