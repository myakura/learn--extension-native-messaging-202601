// 拡張機能のアイコンがクリックされたときの処理
chrome.action.onClicked.addListener((tab) => {
  // 送信するメッセージ（現在のタブのタイトルとURL）
  const message = {
    title: tab.title,
    url: tab.url
  };

  // ネイティブホストの識別名（後でこの名前で設定ファイルを作ります）
  const hostName = "com.myakura.save_to_markdown";

  console.log("Sending message to native host:", message);

  // Native Messagingを使ってメッセージを送信
  chrome.runtime.sendNativeMessage(hostName, message, (response) => {
    if (chrome.runtime.lastError) {
      console.error("Error sending message:", chrome.runtime.lastError.message);
      return;
    }
    console.log("Received response from native host:", response);
  });
});
