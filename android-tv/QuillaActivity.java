package com.quilla.iptv;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.FrameLayout;
import android.widget.Button;
import android.view.Gravity;
import android.widget.MediaController;
import android.widget.VideoView;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.util.Set;
import java.util.HashSet;
import java.util.Arrays;

public final class QuillaActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int CHOOSE_LIST = 1;
    private static final Set<String> ASSETS = new HashSet<>(Arrays.asList(
        "index.html", "app.js", "devices.js", "styles.css", "hls.min.js",
        "quilla.webp", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "manifest.json"
    ));
    private WebView view;
    private FrameLayout screen;
    private VideoView player;
    private Button channelGuide;
    private boolean directPlaybackAccepted;
    private ValueCallback<Uri[]> chooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        view = new WebView(this);
        view.setBackgroundColor(0xff0a0d15);
        screen = new FrameLayout(this);
        screen.addView(view, new FrameLayout.LayoutParams(-1, -1));
        setContentView(screen);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isLocal(uri)) return null;
                String file = uri.getLastPathSegment();
                if (!ASSETS.contains(file) || !("/assets/" + file).equals(uri.getPath())) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, null);
                }
                try {
                    return new WebResourceResponse(mimeType(file), "UTF-8", getAssets().open(file));
                } catch (IOException failure) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, null);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) {
                Uri destination = request.getUrl();
                if (request.isForMainFrame() && "quilla-play".equals(destination.getScheme()) &&
                        "live".equals(destination.getHost()) && isLocal(Uri.parse(web.getUrl()))) {
                    String source = destination.getQueryParameter("source");
                    if (source != null) confirmDirectPlayback(Uri.parse(source));
                    return true;
                }
                return !isLocal(destination);
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                try {
                    startActivityForResult(pick, CHOOSE_LIST);
                } catch (ActivityNotFoundException unavailable) {
                    chooser = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        view.loadUrl("https://" + HOST + "/assets/index.html");
    }

    private void confirmDirectPlayback(Uri source) {
        if (source.getHost() == null ||
                !("https".equals(source.getScheme()) || "http".equals(source.getScheme()))) {
            return;
        }
        if (directPlaybackAccepted) {
            playDirect(source);
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Reproducción directa")
            .setMessage("El proveedor puede enviar el video o los datos de acceso por HTTP sin cifrar. Continúa solo si aceptas ese riesgo para esta sesión.")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Continuar", (dialog, option) -> {
                directPlaybackAccepted = true;
                playDirect(source);
            }).show();
    }

    private void playDirect(Uri source) {
        closeDirect();
        player = new VideoView(this);
        view.setVisibility(android.view.View.GONE);
        screen.addView(player, new FrameLayout.LayoutParams(-1, -1, android.view.Gravity.CENTER));
        channelGuide = new Button(this);
        channelGuide.setText("Guía de canales");
        FrameLayout.LayoutParams guideLayout = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        int margin = Math.round(16 * getResources().getDisplayMetrics().density);
        guideLayout.setMargins(margin, margin, margin, margin);
        screen.addView(channelGuide, guideLayout);
        channelGuide.setOnClickListener(button -> {
            closeDirect();
            view.evaluateJavascript("window.openNativeChannelGuide?.()", null);
        });
        MediaController controls = new MediaController(this);
        player.setMediaController(controls);
        player.setOnErrorListener((media, what, extra) -> {
            closeDirect();
            new AlertDialog.Builder(this)
                .setTitle("No se pudo abrir el canal")
                .setMessage("El reproductor de Android rechazó la transmisión. Código " + what + " / " + extra + ".")
                .setPositiveButton("Volver al catálogo", null).show();
            return true;
        });
        player.setVideoURI(source);
        channelGuide.requestFocus();
        player.start();
    }

    private void closeDirect() {
        if (player == null) return;
        player.stopPlayback();
        screen.removeView(player);
        screen.removeView(channelGuide);
        channelGuide = null;
        player = null;
        view.setVisibility(android.view.View.VISIBLE);
        view.requestFocus();
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    private static String mimeType(String file) {
        if (file.endsWith(".html")) return "text/html";
        if (file.endsWith(".css")) return "text/css";
        if (file.endsWith(".js")) return "application/javascript";
        if (file.endsWith(".webp")) return "image/webp";
        if (file.endsWith(".png")) return "image/png";
        return "application/json";
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == CHOOSE_LIST && chooser != null) {
            ValueCallback<Uri[]> callback = chooser;
            chooser = null;
            callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        }
    }

    @Override public void onBackPressed() {
        if (player != null) {
            closeDirect();
            return;
        }
        view.evaluateJavascript(
            "(() => { for (const id of ['player-overlay','series-modal-overlay']) {" +
            "const dialog=document.getElementById(id); if(dialog&&!dialog.hidden) {" +
            "(document.activeElement||dialog).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}}" +
            "return false; })()", handled -> { if (!"true".equals(handled)) finish(); });
    }

    @Override protected void onStop() {
        closeDirect();
        view.evaluateJavascript("document.querySelector('video')?.pause()", null);
        super.onStop();
    }
}

