package com.grehful.aptprice;

import android.app.Activity;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 화면(assets/www)을 WebView로 띄우고, 네이버 부동산 요청은 자바에서 대신 보낸다(window.Land).
 * "네이버에서 보기"는 앱 안의 두 번째 WebView로 열고, 단지 화면이면 "이 단지 추가"를 켠다.
 */
public class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final String UA = "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final Pattern ID_RE =
            Pattern.compile("(?:complex(?:es)?/(?:info/)?|[?&](?:hscpNo|complexNo)=)(\\d{2,10})");
    private static final int ACCENT = 0xFFC8371E;

    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private WebView app;
    private WebView naver;
    private LinearLayout overlay;
    private TextView addBtn;
    private TextView titleView;
    private volatile String currentId;
    private String pysJs = "[]";
    private String injectJs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashLog();
        String last = readCrash();
        try {
            if (last != null) throw new RuntimeException("지난번 실행 중 오류:\n" + last);
            start();
        } catch (Throwable t) {
            showError(t);
        }
    }

    // ---- 오류가 나면 앱이 꺼지는 대신 내용을 화면에 보여준다 ----
    private java.io.File crashFile() { return new java.io.File(getFilesDir(), "crash.txt"); }

    private void installCrashLog() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread th, Throwable e) {
                try {
                    java.io.FileOutputStream out = new java.io.FileOutputStream(crashFile());
                    out.write(stack(e).getBytes("UTF-8"));
                    out.close();
                } catch (Throwable ignored) { }
                if (prev != null) prev.uncaughtException(th, e);
            }
        });
    }

    private String readCrash() {
        java.io.File f = crashFile();
        if (!f.exists()) return null;
        try {
            String s = readAll(new java.io.FileInputStream(f));
            return s;
        } catch (Throwable e) {
            return null;
        } finally {
            f.delete();
        }
    }

    private static String stack(Throwable e) {
        java.io.StringWriter w = new java.io.StringWriter();
        e.printStackTrace(new java.io.PrintWriter(w));
        return w.toString();
    }

    private void showError(Throwable t) {
        TextView tv = new TextView(this);
        tv.setTextIsSelectable(true);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setTextColor(0xFF1A1816);
        tv.setPadding(dp(16), dp(32), dp(16), dp(32));
        String s = stack(t);
        if (s.length() > 6000) s = s.substring(0, 6000);
        tv.setText("앱 오류가 났어요. 이 화면을 캡처해서 Claude에게 보내 주세요.\n앱을 다시 열면 정상 화면을 다시 시도해요.\n\n" + s);
        android.widget.ScrollView sv = new android.widget.ScrollView(this);
        sv.setBackgroundColor(Color.WHITE);
        sv.addView(tv);
        setContentView(sv);
    }

    private void start() {
        getWindow().setStatusBarColor(ACCENT);

        CookieManager.getInstance().setAcceptCookie(true);

        FrameLayout root = new FrameLayout(this);

        app = new WebView(this);
        WebSettings s = app.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        app.addJavascriptInterface(new Bridge(), "Land");
        app.setWebViewClient(new AssetClient(getAssets()));
        root.addView(app, new FrameLayout.LayoutParams(-1, -1));

        overlay = buildOverlay();
        overlay.setVisibility(View.GONE);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));

        setContentView(root);
        app.loadUrl(START_URL);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private TextView barButton(String text) {
        TextView b = new TextView(this);
        b.setText(text);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(14), 0, dp(14), 0);
        b.setMinWidth(dp(48));
        return b;
    }

    private LinearLayout buildOverlay() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.WHITE);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setBackgroundColor(ACCENT);
        bar.setGravity(Gravity.CENTER_VERTICAL);

        TextView close = barButton("닫기");
        close.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { hideOverlay(); }
        });
        bar.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(52)));

        titleView = new TextView(this);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        titleView.setSingleLine(true);
        titleView.setText("네이버 부동산");
        bar.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        addBtn = barButton("이 단지 추가");
        addBtn.setBackgroundColor(0x33FFFFFF);
        addBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { addCurrent(); }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
        lp.setMargins(dp(4), 0, dp(8), 0);
        bar.addView(addBtn, lp);
        box.addView(bar, new LinearLayout.LayoutParams(-1, dp(52)));

        naver = new WebView(this);
        WebSettings ns = naver.getSettings();
        ns.setJavaScriptEnabled(true);
        ns.setDomStorageEnabled(true);
        ns.setAllowFileAccess(false);
        ns.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(naver, true);
        naver.addJavascriptInterface(new Spy(), "LandSpy");
        naver.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isNaver(url); // 네이버 밖(앱 실행 링크 등)으로는 이동하지 않음
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return proxyArticleApi(req);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                updateAddButton(url);
                inject(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                updateAddButton(url);
                inject(url);
            }
        });
        box.addView(naver, new LinearLayout.LayoutParams(-1, 0, 1f));
        return box;
    }

    private static boolean isNaver(String url) {
        try {
            Uri u = Uri.parse(url);
            String h = u.getHost();
            return "https".equals(u.getScheme()) && h != null && (h.equals("naver.com") || h.endsWith(".naver.com"));
        } catch (Exception e) {
            return false;
        }
    }

    private static String complexId(String url) {
        if (url == null) return null;
        Matcher m = ID_RE.matcher(url);
        return m.find() ? m.group(1) : null;
    }

    private void inject(String url) {
        if (!isNaver(url)) return;
        if (injectJs == null) {
            try {
                injectJs = readAll(getAssets().open("www/naver-inject.js"));
            } catch (IOException e) {
                injectJs = "";
            }
        }
        naver.evaluateJavascript("window.__aptPys=" + pysJs + ";" + injectJs, null);
    }

    /** 네이버 화면이 GET으로 불러오는 매물 목록 API를 대신 받아서, 화면에 넘기고 앱에도 복사한다. */
    private WebResourceResponse proxyArticleApi(WebResourceRequest req) {
        HttpURLConnection c = null;
        try {
            if (!"GET".equalsIgnoreCase(req.getMethod())) return null;
            String url = req.getUrl().toString();
            String path = req.getUrl().getPath();
            if (!isNaver(url) || path == null) return null;
            String lp = path.toLowerCase();
            if (!lp.matches(".*(article|real|price|deal|trade|graph|chart).*") || lp.matches(".*\\.(js|css|png|jpe?g|gif|svg|webp|woff2?|html?)$")) return null;
            if (!(lp.contains("api") || lp.contains("ajax") || lp.contains("getcomplexarticlelist") || lp.contains("/complex/"))) return null;

            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            for (Map.Entry<String, String> h : req.getRequestHeaders().entrySet()) {
                String k = h.getKey();
                if (k == null || k.equalsIgnoreCase("Accept-Encoding")) continue;
                c.setRequestProperty(k, h.getValue());
            }
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) return null; // 실패하면 WebView가 직접 다시 받게 둔다
            byte[] data = readBytes(c.getInputStream());

            Map<String, String> headers = new HashMap<>();
            for (Map.Entry<String, java.util.List<String>> h : c.getHeaderFields().entrySet()) {
                String k = h.getKey();
                if (k == null || h.getValue() == null || h.getValue().isEmpty()) continue;
                String lk = k.toLowerCase();
                if (lk.equals("content-encoding") || lk.equals("content-length") || lk.equals("transfer-encoding")) continue;
                if (lk.equals("set-cookie")) {
                    for (String v : h.getValue()) CookieManager.getInstance().setCookie(url, v);
                    continue;
                }
                headers.put(k, h.getValue().get(0));
            }
            String ct = c.getContentType();
            String mime = ct == null ? "application/json" : ct.split(";")[0].trim();
            if (mime.contains("json") || mime.startsWith("text/")) {
                forwardCapture(url, new String(data, "UTF-8"));
            }
            String msg = c.getResponseMessage();
            return new WebResourceResponse(mime, "utf-8", code, (msg == null || msg.isEmpty()) ? "OK" : msg,
                    headers, new ByteArrayInputStream(data));
        } catch (Throwable e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void forwardCapture(String url, String body) {
        if (body == null || body.length() > 3000000) return;
        String t = body.trim();
        if (!(t.startsWith("{") || t.startsWith("["))) return;
        String id = complexId(url);
        if (id == null) id = currentId;
        callJs("window.__captured(" + JSONObject.quote(id == null ? "" : id) + "," + JSONObject.quote(url) + ","
                + JSONObject.quote(body) + ")");
    }

    /** 네이버 화면 안의 스크립트가 불러온 매물 목록을 넘겨준다. */
    private final class Spy {
        @JavascriptInterface
        public void capture(String url, String body) {
            if (url != null && isNaver(url)) forwardCapture(url, body);
        }
    }

    private void updateAddButton(String url) {
        String found = complexId(url);
        if (found != null) currentId = found;
        boolean ok = found != null;
        addBtn.setEnabled(ok);
        addBtn.setAlpha(ok ? 1f : 0.4f);
        String t = naver.getTitle();
        if (t != null && !t.isEmpty()) titleView.setText(t);
    }

    private void addCurrent() {
        String id = complexId(naver.getUrl());
        if (id == null) return;
        String title = naver.getTitle();
        callJs("window.__addFromNaver(" + JSONObject.quote(id) + "," + JSONObject.quote(title == null ? "" : title) + ")");
        hideOverlay();
    }

    private void showOverlay(String url, String cid, String pys) {
        if (!isNaver(url)) return;
        currentId = (cid == null || cid.isEmpty()) ? null : cid;
        StringBuilder b = new StringBuilder("[");
        if (pys != null) {
            for (String p : pys.split(",")) {
                String d = p.replaceAll("[^0-9]", "");
                if (d.isEmpty()) continue;
                if (b.length() > 1) b.append(',');
                b.append(d);
            }
        }
        pysJs = b.append(']').toString();
        titleView.setText("네이버 부동산");
        updateAddButton(url);
        overlay.setVisibility(View.VISIBLE);
        naver.loadUrl(url);
    }

    private void hideOverlay() {
        overlay.setVisibility(View.GONE);
        naver.loadUrl("about:blank");
        naver.clearHistory();
    }

    @Override
    public void onBackPressed() {
        if (overlay != null && overlay.getVisibility() == View.VISIBLE) {
            if (naver.canGoBack()) naver.goBack();
            else hideOverlay();
            return;
        }
        if (app == null) { super.onBackPressed(); return; }
        // 화면 안 그래프 창이 열려 있으면 그것부터 닫는다
        app.evaluateJavascript("window.__back ? window.__back() : false", new android.webkit.ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if (!"true".equals(v)) finish();
            }
        });
    }

    private void callJs(final String js) {
        app.post(new Runnable() {
            @Override public void run() { app.evaluateJavascript(js, null); }
        });
    }

    /** 네이버에 GET 요청. 결과는 window.__landDone(id, status, body, finalUrl) 로 돌려준다. */
    private void fetch(String id, String url) {
        int status = 0;
        String body = "";
        String finalUrl = url;
        HttpURLConnection c = null;
        try {
            if (!isNaver(url)) throw new IOException("blocked");
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept", "application/json, text/html, */*");
            c.setRequestProperty("Accept-Language", "ko-KR,ko;q=0.9");
            c.setRequestProperty("Referer", "https://m.land.naver.com/");
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            status = c.getResponseCode();
            finalUrl = c.getURL().toString();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) body = readAll(in);
        } catch (Exception e) {
            status = 0;
        } finally {
            if (c != null) c.disconnect();
        }
        callJs("window.__landDone(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(body) + ","
                + JSONObject.quote(finalUrl) + ")");
    }

    private static byte[] readBytes(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        try {
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            in.close();
        }
        return out.toByteArray();
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        int total = 0;
        try {
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 4 * 1024 * 1024) break;
                out.write(buf, 0, n);
            }
        } finally {
            in.close();
        }
        return new String(out.toByteArray(), "UTF-8");
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        if (app != null) app.destroy();
        if (naver != null) naver.destroy();
        super.onDestroy();
    }

    private final class Bridge {
        @JavascriptInterface
        public void get(final String id, final String url) {
            pool.execute(new Runnable() {
                @Override public void run() { fetch(id, url); }
            });
        }

        @JavascriptInterface
        public void openNaver(final String url, final String cid, final String pys) {
            runOnUiThread(new Runnable() {
                @Override public void run() { showOverlay(url, cid, pys); }
            });
        }
    }

    /** https://appassets.androidplatform.net/... 요청을 assets/www 파일로 응답한다. */
    private static final class AssetClient extends WebViewClient {
        private static final Map<String, String> MIME = new HashMap<>();

        static {
            MIME.put("html", "text/html");
            MIME.put("js", "text/javascript");
            MIME.put("css", "text/css");
            MIME.put("png", "image/png");
            MIME.put("svg", "image/svg+xml");
        }

        private final AssetManager assets;

        AssetClient(AssetManager assets) { this.assets = assets; }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!ASSET_HOST.equals(url.getHost())) return null;
            String path = url.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            if (path.contains("..")) return notFound();
            String ext = path.substring(path.lastIndexOf('.') + 1);
            String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
            try {
                InputStream in = assets.open("www" + path);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "utf-8" : null, 200, "OK", headers, in);
            } catch (IOException e) {
                return notFound();
            }
        }

        private static WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return true; // 화면 안 링크로 앱 화면이 바뀌지 않게
        }
    }
}
