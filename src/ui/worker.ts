const whatsAppOrigin = "https://web.whatsapp.com";

chrome.action.onClicked.addListener(tab => {
  const panel = new URL(chrome.runtime.getURL("index.html"));
  if (tab.id !== undefined && tab.url && new URL(tab.url).origin === whatsAppOrigin) {
    panel.searchParams.set("tab", String(tab.id));
  }
  void chrome.tabs.create({ url: panel.href });
});
