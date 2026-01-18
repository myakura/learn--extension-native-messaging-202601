#!/bin/zsh

# エラーが発生したら停止
set -e

# --- 設定 ---

HOST_NAME="com.myakura.save_to_markdown"
MANIFEST_FILE="${HOST_NAME}.json"
WRAPPER_SCRIPT="host.sh"
MAIN_SCRIPT="save-to-markdown.mjs"
CONFIG_FILE="config.json"

# ブラウザ名とインストール先ディレクトリの定義（連想配列）
typeset -A BROWSER_PATHS
BROWSER_PATHS=(
  [chrome]="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
  [chrome-beta]="$HOME/Library/Application Support/Google/Chrome Beta/NativeMessagingHosts"
  [chrome-dev]="$HOME/Library/Application Support/Google/Chrome Dev/NativeMessagingHosts"
  [chrome-canary]="$HOME/Library/Application Support/Google/Chrome Canary/NativeMessagingHosts"
  [chromium]="$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
  [edge]="$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
  [edge-beta]="$HOME/Library/Application Support/Microsoft Edge Beta/NativeMessagingHosts"
  [edge-dev]="$HOME/Library/Application Support/Microsoft Edge Dev/NativeMessagingHosts"
  [edge-canary]="$HOME/Library/Application Support/Microsoft Edge Canary/NativeMessagingHosts"
)

# --- 引数の解析 ---

DEST_DIR=""
SELECTED_BROWSERS=()

# 引数を順番に処理
for arg in "$@"; do
  # まだインストール先が決まっていない場合
  if [[ -z "$DEST_DIR" ]]; then
    if [[ -n "${BROWSER_PATHS[$arg]}" ]]; then
      # 最初の引数が既知のブラウザキーなら、インストール先は「現在のディレクトリ」
      DEST_DIR="."
      SELECTED_BROWSERS+=("$arg")
    else
      # そうでなければ、最初の引数は「インストール先パス」
      DEST_DIR="$arg"
    fi
  else
    # 2つ目以降の引数はブラウザ名として扱う
    SELECTED_BROWSERS+=("$arg")
  fi
done

# デフォルト設定
if [[ -z "$DEST_DIR" ]]; then
  DEST_DIR="."
fi

# --- インストール先の準備 ---

if [[ "$DEST_DIR" != "." ]]; then
  # --- コピーモード ---
  print "Installation target directory: $DEST_DIR"
  
  mkdir -p "$DEST_DIR"
  # Zshでの絶対パス取得 (A修飾子で絶対パス化もできるが、互換性のためcd方式で)
  INSTALL_DIR=$(cd "$DEST_DIR" && pwd)
  
  print "Copying files..."
  cp "$WRAPPER_SCRIPT" "$MAIN_SCRIPT" "$INSTALL_DIR/"
  
  if [[ -f "$CONFIG_FILE" ]]; then
    cp "$CONFIG_FILE" "$INSTALL_DIR/"
  fi
  
  HOST_PATH="${INSTALL_DIR}/${WRAPPER_SCRIPT}"
else
  # --- In-placeモード ---
  print "Using current directory."
  INSTALL_DIR=${0:a:h} # Zsh: スクリプトのあるディレクトリの絶対パス
  HOST_PATH="${INSTALL_DIR}/${WRAPPER_SCRIPT}"
fi

# スクリプトの確認と権限付与
if [[ ! -f "$HOST_PATH" ]]; then
  print -u2 "Error: $WRAPPER_SCRIPT not found at $HOST_PATH"
  exit 1
fi

if [[ ! -x "$HOST_PATH" ]]; then
  print "Giving execution permission..."
  chmod +x "$HOST_PATH"
fi

# --- マニフェストのパス更新 ---

if [[ -f "$MANIFEST_FILE" ]]; then
  # sedの区切り文字には | を使用
  MANIFEST_CONTENT=$(sed "s|\"path\": \".*\"|\"path\": \"$HOST_PATH\"|" "$MANIFEST_FILE")
else
  print -u2 "Error: Source $MANIFEST_FILE not found."
  exit 1
fi

# --- ブラウザへのインストール ---

TARGET_LIST=()

if (( ${#SELECTED_BROWSERS} == 0 )); then
  # 指定がなければ全種類を試す
  print "No specific browser selected. Attempting to install for all supported browsers..."
  for key in ${(k)BROWSER_PATHS}; do
    path="${BROWSER_PATHS[$key]}"
    # 親ディレクトリ（ブラウザの設定フォルダ）が存在する場合のみ対象にする
    if [[ -d "$(dirname "$path")" ]]; then
      TARGET_LIST+=("$path")
    fi
  done
else
  # 指定されたブラウザのみ
  print "Selected browsers: ${SELECTED_BROWSERS[*]}"
  for b in "${SELECTED_BROWSERS[@]}"; do
    if [[ -n "${BROWSER_PATHS[$b]}" ]]; then
      path="${BROWSER_PATHS[$b]}"
      BROWSER_ROOT="$(dirname "$path")"
      if [[ -d "$BROWSER_ROOT" ]]; then
        TARGET_LIST+=("$path")
      else
        print "Warning: Browser directory not found for '$b'. Skipping."
      fi
    else
      print "Warning: Unknown browser keyword '$b'. Ignoring."
    fi
  done
fi

# 実際のインストール処理
INSTALLED_COUNT=0

if (( ${#TARGET_LIST} == 0 )); then
  print "No valid browser directories found to install to."
  exit 1
fi

for TARGET_DIR in "${TARGET_LIST[@]}"; do
  mkdir -p "$TARGET_DIR"
  echo "$MANIFEST_CONTENT" > "$TARGET_DIR/$MANIFEST_FILE"
  print "  [OK] Installed to: $TARGET_DIR/$MANIFEST_FILE"
  ((INSTALLED_COUNT++))
done

print "Installation complete! ($INSTALLED_COUNT locations)"