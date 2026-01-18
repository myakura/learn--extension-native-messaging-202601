#!/usr/bin/env node

import { stdin, stdout, stderr } from 'node:process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ESM（ECMAScript Modules）では __dirname が直接使えないため、
 * import.meta.url（現在のファイルのURL）から実行ディレクトリのパスを生成します。
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * デバッグ用ログ出力関数
 * Native Messaging では stdout（標準出力）を通信に使うため、
 * デバッグ用のメッセージは stderr（標準エラー出力）に書き出す必要があります。
 */
function log(msg) {
  const timestamp = new Date().toISOString();
  stderr.write(`[Host ${timestamp}] ${msg}\n`);
}

/**
 * ブラウザ拡張からの Native Messaging 通信を支え、
 * タブ情報を Markdown ファイルとして保存するメインクラス。
 */
class NativeMessagingHost {
  constructor() {
    /** @type {Buffer} 受信データを一時的に貯めるバッファ */
    this.buffer = Buffer.alloc(0);
    /** @type {number|null} 次に受信するメッセージの予定長 */
    this.messageLength = null;
    /** @type {{savePath: string}} アプリケーションの設定 */
    this.config = { savePath: "YYYY-MM-DD.md" };
  }

  /**
   * ホストプロセスの実行を開始する。
   * 設定を読み込み、標準入力の監視を開始します。
   * @returns {Promise<void>}
   */
  async start() {
    log("Starting Native Host...");
    await this.loadConfig();

    stdin.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.processBuffer();
    });

    stdin.on('end', () => {
      log("Stdin closed, exiting.");
      process.exit(0);
    });
  }

  /**
   * config.json があれば読み込み、内部設定を更新する。
   * @returns {Promise<void>}
   */
  async loadConfig() {
    const configPath = path.join(__dirname, 'config.json');
    try {
      const data = await fs.readFile(configPath, 'utf8');
      const json = JSON.parse(data);
      if (json.savePath) {
        this.config.savePath = json.savePath;
        log(`Loaded config: savePath="${this.config.savePath}"`);
      }
    } catch (err) {
      log(`Config not found or invalid (${err.message}), using default.`);
    }
  }

  /**
   * バッファ内のデータを解析し、完全なメッセージ（長さ+本体）があれば取り出す。
   * 通信プロトコルに従い、再帰的にすべてのメッセージを処理します。
   * @returns {Promise<void>}
   */
  async processBuffer() {
    while (true) {
      // 1. メッセージの長さを取得（最初の4バイト）
      if (this.messageLength === null) {
        if (this.buffer.length >= 4) {
          this.messageLength = this.buffer.readUInt32LE(0);
          this.buffer = this.buffer.subarray(4);
        } else {
          break;
        }
      }

      // 2. メッセージ本体を取得
      if (this.messageLength !== null) {
        if (this.buffer.length >= this.messageLength) {
          const content = this.buffer.subarray(0, this.messageLength);
          this.buffer = this.buffer.subarray(this.messageLength);
          
          await this.handleMessageContent(content);

          this.messageLength = null;
        } else {
          break;
        }
      }
    }
  }

  /**
   * 受信したメッセージバイナリをJSONとして解析する。
   * @param {Buffer} contentBuffer 受信したメッセージ本体のバッファ
   * @returns {Promise<void>}
   */
  async handleMessageContent(contentBuffer) {
    try {
      const jsonStr = contentBuffer.toString('utf8');
      const message = JSON.parse(jsonStr);
      await this.onMessage(message);
    } catch (err) {
      log(`Error processing message: ${err.message}`);
      this.sendResponse({ status: "error", message: err.message });
    }
  }

  /**
   * 解析されたJSONメッセージに基づき、保存処理とレスポンス送信を行う。
   * @param {Object} message 受信したJSONオブジェクト
   * @param {string} message.title タブのタイトル
   * @param {string} message.url タブのURL
   * @returns {Promise<void>}
   */
  async onMessage(message) {
    log(`Received message: ${JSON.stringify(message)}`);
    
    try {
      const filePath = await this.saveToMarkdown(message);
      this.sendResponse({ status: "success", message: "Saved", path: filePath });
    } catch (err) {
      log(`Failed to save: ${err.message}`);
      throw err;
    }
  }

  /**
   * 指定された形式でMarkdownファイルに情報を追記する。
   * ディレクトリが存在しない場合は再帰的に作成します。
   * @param {Object} data 保存するデータ
   * @param {string} data.title ページのタイトル
   * @param {string} data.url ページのURL
   * @returns {Promise<string>} 保存されたファイルの絶対パス
   */
  async saveToMarkdown(data) {
    const now = new Date();
    const year = now.getFullYear().toString();
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const day = now.getDate().toString().padStart(2, '0');

    let savePathStr = this.config.savePath
      .replace(/YYYY/g, year)
      .replace(/MM/g, month)
      .replace(/DD/g, day);

    const absolutePath = path.resolve(__dirname, savePathStr);

    const dir = path.dirname(absolutePath);
    await fs.mkdir(dir, { recursive: true });

    const markdownContent = `- [${data.title}](${data.url})\n`;
    await fs.appendFile(absolutePath, markdownContent, 'utf8');
    
    log(`Appended to ${absolutePath}`);
    return absolutePath;
  }

  /**
   * ブラウザ拡張側へデータを送信する。
   * メッセージの長さを表す4バイトのヘッダーを付与して標準出力に書き出します。
   * @param {Object} response 送信するJSONオブジェクト
   */
  sendResponse(response) {
    const json = JSON.stringify(response);
    const responseBuffer = Buffer.from(json, 'utf8');
    
    // 長さ情報をヘッダーとして作成
    const header = Buffer.alloc(4);
    header.writeUInt32LE(responseBuffer.length, 0);

    // 標準出力に書き出すことでブラウザへ送られる
    stdout.write(header);
    stdout.write(responseBuffer);
  }
}

// 実行開始
const host = new NativeMessagingHost();
host.start();