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

import org.json.JSONArray;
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
    private volatile boolean autoPending = false;
    private String statusText = "";
    private volatile int[] wantPys = new int[0];
    private volatile boolean filterOn = true;
    private String pysJs = "[]";
    private boolean scrollMode = false;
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

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getBooleanExtra("auto", false) && app != null) {
            callJs("window.__autoUpdate&&window.__autoUpdate()");
        }
    }

    private void start() {
        autoPending = getIntent() != null && getIntent().getBooleanExtra("auto", false);
        AutoUpdate.schedule(this);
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
                // 네이버 요청은 모두 WebView가 직접 받는다 (대신 받으면 느려짐)
                return null;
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

    private synchronized String injectScript() {
        if (injectJs == null) {
            try {
                injectJs = readAll(getAssets().open("www/naver-inject.js"));
            } catch (IOException e) {
                injectJs = "";
            }
        }
        return injectJs;
    }

    private void inject(String url) {
        if (!isNaver(url)) return;
        naver.evaluateJavascript("window.__aptPys=" + pysJs + ";window.__aptScroll=" + scrollMode + ";" + injectScript(), null);
    }

    /**
     * 네이버 화면(HTML 문서)을 대신 받아 <head> 맨 앞에 앱 스크립트를 넣는다.
     * 그래야 네이버 화면이 매물 목록을 처음 불러올 때부터 매매·고른 평형만 남길 수 있다.
     */
    private WebResourceResponse injectIntoDocument(WebResourceRequest req) {
        if (!req.isForMainFrame() || !"GET".equalsIgnoreCase(req.getMethod())) return null;
        String url = req.getUrl().toString();
        if (!isNaver(url)) return null;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false); // 이동은 WebView가 직접 하게 둔다
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            for (Map.Entry<String, String> h : req.getRequestHeaders().entrySet()) {
                String k = h.getKey();
                if (k == null || k.equalsIgnoreCase("Accept-Encoding")) continue;
                c.setRequestProperty(k, h.getValue());
            }
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            if (c.getResponseCode() != 200) return null;
            String ct = c.getContentType();
            if (ct == null || !ct.toLowerCase().contains("text/html")) return null;
            String html = new String(readBytes(c.getInputStream()), "UTF-8");

            Map<String, String> headers = new HashMap<>();
            for (Map.Entry<String, java.util.List<String>> h : c.getHeaderFields().entrySet()) {
                String k = h.getKey();
                if (k == null || h.getValue() == null || h.getValue().isEmpty()) continue;
                String lk = k.toLowerCase();
                if (lk.equals("set-cookie")) {
                    for (String v : h.getValue()) CookieManager.getInstance().setCookie(url, v);
                    continue;
                }
                if (lk.equals("content-encoding") || lk.equals("content-length") || lk.equals("transfer-encoding")
                        || lk.startsWith("content-security-policy") || lk.equals("content-type")) continue;
                headers.put(k, h.getValue().get(0));
            }
            String script = "<script>window.__aptPys=" + pysJs + ";"
                    + injectScript().replace("</script", "<\\/script") + "</script>";
            int i = html.toLowerCase().indexOf("<head");
            int j = i >= 0 ? html.indexOf('>', i) : -1;
            html = j >= 0 ? html.substring(0, j + 1) + script + html.substring(j + 1) : script + html;
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers,
                    new ByteArrayInputStream(html.getBytes("UTF-8")));
        } catch (Throwable e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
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
            if (!lp.matches(".*(article|real|price|deal|trade|graph|chart|tax|public|official|pblntf).*") || lp.matches(".*\\.(js|css|png|jpe?g|gif|svg|webp|woff2?|html?)$")) return null;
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
                String text = new String(data, "UTF-8");
                forwardCapture(url, text);
                byte[] filtered = filterForPage(text);
                if (filtered != null) data = filtered;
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

    // ---- 네이버 화면에 넘기기 전에 매물 목록을 '매매 + 고른 평형(유사면적)'만 남긴다 ----
    private static final String[] TT = {"tradTpNm", "tradeTypeName", "tradeTypeNm", "tradTpCd", "tradeTypeCode", "tradeType"};
    private static final String[] EX = {"spc2", "area2", "exclusiveArea", "exclusiveSpace", "exclusiveSize"};
    private static final String[] SUP = {"spc1", "area1", "supplyArea", "supplySpace", "supplySize"};
    private int removedCount;

    private static Object field(JSONObject o, String k) {
        if (o.has(k) && !o.isNull(k)) return o.opt(k);
        String[] subs = {"spaceInfo", "priceInfo", "areaInfo"};
        for (String sk : subs) {
            JSONObject so = o.optJSONObject(sk);
            if (so != null && so.has(k) && !so.isNull(k)) return so.opt(k);
        }
        return null;
    }

    private static String tradeOf(JSONObject o) {
        for (String k : TT) {
            Object v = field(o, k);
            if (v == null) continue;
            String t = String.valueOf(v).trim();
            if (t.equals("A1") || t.equals("DEAL") || t.equals("매매")) return "매매";
            if (t.equals("B1") || t.equals("LEASE") || t.equals("전세")) return "전세";
            if (t.equals("B2") || t.equals("RENT") || t.equals("월세")) return "월세";
        }
        return null;
    }

    private static double areaOf(JSONObject o, String[] keys) {
        for (String k : keys) {
            Object v = field(o, k);
            if (v == null) continue;
            String d = String.valueOf(v).replaceAll("[^0-9.]", "");
            try {
                double n = Double.parseDouble(d);
                if (n > 0) return n;
            } catch (Exception ignored) { }
        }
        return -1;
    }

    private static int band(double ex, double sup) {
        if (ex > 0) {
            if (ex >= 55 && ex < 66) return 25;
            if (ex >= 66 && ex < 80) return 30;
            if (ex >= 80 && ex <= 90) return 33;
            if (ex >= 105 && ex <= 125) return 40;
            return 0;
        }
        double p = sup / 3.3058;
        if (p >= 22.5 && p < 27.5) return 25;
        if (p >= 27.5 && p < 31.5) return 30;
        if (p >= 31.5 && p < 36) return 33;
        if (p >= 38 && p < 43.5) return 40;
        return 0;
    }

    /** 객체 안(조금 깊은 곳까지)에서 매물 하나를 찾는다. */
    private static JSONObject findArticle(Object v, int depth) {
        if (!(v instanceof JSONObject) || depth > 3) return null;
        JSONObject o = (JSONObject) v;
        if (tradeOf(o) != null && (areaOf(o, EX) > 0 || areaOf(o, SUP) > 0)) return o;
        java.util.Iterator<String> it = o.keys();
        while (it.hasNext()) {
            JSONObject f = findArticle(o.opt(it.next()), depth + 1);
            if (f != null) return f;
        }
        return null;
    }

    private boolean keep(JSONObject art) {
        if (!"매매".equals(tradeOf(art))) return false;
        int b = band(areaOf(art, EX), areaOf(art, SUP));
        for (int p : wantPys) if (p == b) return true;
        return false;
    }

    private Object filterJson(Object v, int depth) throws Exception {
        if (depth > 10) return v;
        if (v instanceof JSONArray) {
            JSONArray a = (JSONArray) v, out = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                Object el = a.opt(i);
                JSONObject art = findArticle(el, 0);
                if (art != null) {
                    if (keep(art)) out.put(el); else removedCount++;
                } else {
                    out.put(filterJson(el, depth + 1));
                }
            }
            return out;
        }
        if (v instanceof JSONObject) {
            JSONObject o = (JSONObject) v;
            java.util.List<String> keys = new java.util.ArrayList<>();
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) keys.add(it.next());
            for (String k : keys) o.put(k, filterJson(o.opt(k), depth + 1));
            return o;
        }
        return v;
    }

    /** 걸렀으면 새 내용, 거를 것이 없으면 null. */
    private synchronized byte[] filterForPage(String body) {
        if (wantPys.length == 0 || !filterOn) return null;
        try {
            String t = body.trim();
            Object root = t.startsWith("[") ? new JSONArray(t) : new JSONObject(t);
            removedCount = 0;
            Object out = filterJson(root, 0);
            if (removedCount == 0) return null;
            final int n = removedCount;
            naver.post(new Runnable() {
                @Override public void run() {
                    naver.evaluateJavascript("window.__aptNet=(window.__aptNet||0)+" + n
                            + ";window.__aptFilter&&window.__aptFilter.run();", null);
                }
            });
            return out.toString().getBytes("UTF-8");
        } catch (Throwable e) {
            return null;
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

        @JavascriptInterface
        public boolean filterOn() { return filterOn; }

        @JavascriptInterface
        public void dealsDom(String json) {
            if (json == null || json.length() > 30000) return;
            String id = currentId;
            callJs("window.__dealsDom&&window.__dealsDom(" + JSONObject.quote(id == null ? "" : id) + "," + JSONObject.quote(json) + ")");
        }

        @JavascriptInterface
        public void diag(String json) {
            if (json == null || json.length() > 20000) return;
            String id = currentId;
            callJs("window.__diag&&window.__diag(" + JSONObject.quote(id == null ? "" : id) + "," + JSONObject.quote(json) + ")");
        }

        @JavascriptInterface
        public void taxInfo(String json) {
            if (json == null || json.length() > 2000) return;
            String id = currentId;
            callJs("window.__taxInfo&&window.__taxInfo(" + JSONObject.quote(id == null ? "" : id) + "," + JSONObject.quote(json) + ")");
        }

        @JavascriptInterface
        public void setFilter(boolean on) { filterOn = on; }
    }

    private void updateAddButton(String url) {
        String found = complexId(url);
        if (found != null) currentId = found;
        boolean ok = found != null;
        addBtn.setEnabled(ok);
        addBtn.setAlpha(ok ? 1f : 0.4f);
        String t = naver.getTitle();
        if (statusText != null && !statusText.isEmpty()) titleView.setText(statusText);
        else if (t != null && !t.isEmpty()) titleView.setText(t);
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
        scrollMode = pys != null && pys.contains("scroll");
        filterOn = true;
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
        try {
            JSONArray arr = new JSONArray(pysJs);
            int[] w = new int[arr.length()];
            for (int i = 0; i < w.length; i++) w[i] = arr.getInt(i);
            wantPys = w;
        } catch (Exception e) {
            wantPys = new int[0];
        }
        titleView.setText("네이버 부동산");
        updateAddButton(url);
        overlay.setVisibility(View.VISIBLE);
        naver.loadUrl(url);
    }

    private void hideOverlay() {
        overlay.setVisibility(View.GONE);
        naver.loadUrl("about:blank");
        naver.clearHistory();
        callJs("window.__naverClosed&&window.__naverClosed()");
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

        /** 자동 업데이트 설정 */
        @JavascriptInterface
        public void setSchedule(boolean on, int h, int m, int days) {
            AutoUpdate.save(MainActivity.this, on, h, m, days);
            if (on && android.os.Build.VERSION.SDK_INT >= 33) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7);
                        }
                    }
                });
            }
        }

        @JavascriptInterface
        public String getSchedule() { return AutoUpdate.json(MainActivity.this); }

        /** 알림을 눌러 열렸으면 한 번만 true */
        @JavascriptInterface
        public boolean consumeAuto() { boolean a = autoPending; autoPending = false; return a; }

        /** 네이버 화면의 탭(예: '시세')을 누른다 */
        @JavascriptInterface
        public void clickNaverTab(final String name) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    naver.evaluateJavascript("window.__aptClickTab&&window.__aptClickTab(" + JSONObject.quote(name) + ")", null);
                }
            });
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        cm.setPrimaryClip(android.content.ClipData.newPlainText("단지 시세 진단", text == null ? "" : text));
                        android.widget.Toast.makeText(MainActivity.this, "복사했어요", android.widget.Toast.LENGTH_SHORT).show();
                    } catch (Exception e) { }
                }
            });
        }

        @JavascriptInterface
        public void closeNaver() {
            runOnUiThread(new Runnable() {
                @Override public void run() { if (overlay.getVisibility() == View.VISIBLE) hideOverlay(); }
            });
        }

        /** 전체 업데이트 중 진행 상황을 네이버 화면 위쪽 막대에 표시 */
        @JavascriptInterface
        public void status(final String msg) {
            runOnUiThread(new Runnable() {
                @Override public void run() { statusText = msg; if (msg != null && !msg.isEmpty()) titleView.setText(msg); }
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
