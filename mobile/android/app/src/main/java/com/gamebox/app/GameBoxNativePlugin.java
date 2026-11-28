package com.gamebox.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "GameBoxNative")
public class GameBoxNativePlugin extends Plugin {

    // ---------- 权限（安卓 9/10 的旧式存储权限） ----------
    @PluginMethod
    public void ensurePermissions(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT <= 29) {
            try {
                int granted = getContext().checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE");
                if (granted != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    getActivity().requestPermissions(new String[]{"android.permission.WRITE_EXTERNAL_STORAGE"}, 9100);
                }
            } catch (Exception e) { /* ignore */ }
        }
        call.resolve(new JSObject().put("ok", true));
    }

    // ---------- 顶部安全区（状态栏 + 挖孔）真实高度 ----------
    @PluginMethod
    public void getTopInset(PluginCall call) {
        int px = 0;
        try {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsets wi = getActivity().getWindow().getDecorView().getRootWindowInsets();
                if (wi != null) {
                    android.graphics.Insets sb = wi.getInsets(android.view.WindowInsets.Type.statusBars());
                    android.graphics.Insets cut = wi.getInsets(android.view.WindowInsets.Type.displayCutout());
                    px = Math.max(sb.top, cut.top);
                }
            } else if (android.os.Build.VERSION.SDK_INT >= 23) {
                android.view.WindowInsets wi = getActivity().getWindow().getDecorView().getRootWindowInsets();
                if (wi != null) px = wi.getSystemWindowInsetTop();
            }
        } catch (Exception e) { /* ignore */ }
        float density = getContext().getResources().getDisplayMetrics().density;
        JSObject ret = new JSObject();
        ret.put("topDp", (int) Math.ceil(px / density));
        call.resolve(ret);
    }

    // ---------- 路径解析 ----------
    private File resolveFile(String p) {
        if (p == null) return null;
        if (p.startsWith("app:/")) {
            return new File(getContext().getFilesDir(), p.substring("app:/".length()));
        }
        return new File(p);
    }

    private DocumentFile resolveDoc(String p) {
        if (p != null && p.startsWith("saf:")) {
            Uri uri = Uri.parse(p.substring(4));
            DocumentFile d = DocumentFile.fromTreeUri(getContext(), uri);
            if (d != null) return d;
            return DocumentFile.fromSingleUri(getContext(), uri);
        }
        return null;
    }

    // ---------- 文件选择 ----------
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickFolderResult");
    }

    @PluginMethod
    public void pickFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickFilesResult");
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try {
                getContext().getContentResolver().takePersistableUriPermission(uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception e) { /* ignore */ }
            String name = "";
            DocumentFile d = DocumentFile.fromTreeUri(getContext(), uri);
            if (d != null) name = d.getName() != null ? d.getName() : "";
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            ret.put("name", name);
            call.resolve(ret);
        } else {
            call.resolve(new JSObject().put("uri", JSObject.NULL));
        }
    }

    @ActivityCallback
    private void pickFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSArray items = new JSArray();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                    uris.add(data.getClipData().getItemAt(i).getUri());
                }
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            for (Uri uri : uris) {
                try {
                    getContext().getContentResolver().takePersistableUriPermission(uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception e) { /* ignore */ }
                String name = "";
                DocumentFile d = DocumentFile.fromSingleUri(getContext(), uri);
                if (d != null) name = d.getName() != null ? d.getName() : "file";
                JSObject it = new JSObject();
                it.put("uri", uri.toString());
                it.put("name", name);
                items.put(it);
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    // ---------- 所有文件访问权限 ----------
    @PluginMethod
    public void hasAllFiles(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("value", Environment.isExternalStorageManager());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestAllFiles(PluginCall call) {
        if (Environment.isExternalStorageManager()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            getContext().startActivity(intent);
        } catch (Exception e) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                getContext().startActivity(intent);
            } catch (Exception e2) { /* ignore */ }
        }
        JSObject ret = new JSObject();
        ret.put("granted", Environment.isExternalStorageManager());
        call.resolve(ret);
    }

    // ---------- 文件系统操作 ----------
    @PluginMethod
    public void mkdir(PluginCall call) {
        String p = call.getString("path");
        File f = resolveFile(p);
        if (f == null) { call.reject("无法解析路径"); return; }
        boolean ok = f.exists() || f.mkdirs();
        call.resolve(new JSObject().put("ok", ok));
    }

    @PluginMethod
    public void stat(PluginCall call) {
        String p = call.getString("path");
        JSObject ret = new JSObject();
        File f = resolveFile(p);
        if (f != null && f.exists()) {
            ret.put("exists", true);
            ret.put("isDir", f.isDirectory());
            long[] agg = aggregate(f);
            ret.put("size", agg[0]);
            ret.put("fileCount", agg[1]);
            ret.put("mtime", f.lastModified());
        } else if (p != null && p.startsWith("saf:")) {
            DocumentFile d = resolveDoc(p);
            if (d != null && d.exists()) {
                ret.put("exists", true);
                ret.put("isDir", d.isDirectory());
                ret.put("size", docSize(d));
                ret.put("fileCount", docCount(d));
            } else {
                ret.put("exists", false);
            }
        } else {
            ret.put("exists", false);
        }
        call.resolve(ret);
    }

    private long[] aggregate(File f) {
        long[] out = new long[]{0, 0};
        if (f.isFile()) { out[0] = f.length(); out[1] = 1; return out; }
        File[] kids = f.listFiles();
        if (kids == null) return out;
        for (File k : kids) {
            long[] sub = aggregate(k);
            out[0] += sub[0];
            out[1] += sub[1];
        }
        return out;
    }

    private long docSize(DocumentFile d) {
        if (d == null) return 0;
        if (d.isFile()) return d.length();
        long total = 0;
        for (DocumentFile k : d.listFiles()) total += docSize(k);
        return total;
    }

    private long docCount(DocumentFile d) {
        if (d == null) return 0;
        if (d.isFile()) return 1;
        long total = 0;
        for (DocumentFile k : d.listFiles()) total += docCount(k);
        return total;
    }

    @PluginMethod
    public void listDir(PluginCall call) {
        String p = call.getString("path");
        JSArray items = new JSArray();
        File f = resolveFile(p);
        if (f != null && f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                java.util.Arrays.sort(kids);
                for (File k : kids) {
                    JSObject it = new JSObject();
                    it.put("name", k.getName());
                    it.put("isDir", k.isDirectory());
                    it.put("size", k.isFile() ? k.length() : 0);
                    it.put("mtime", k.lastModified());
                    items.put(it);
                }
            }
        } else if (p != null && p.startsWith("saf:")) {
            DocumentFile d = resolveDoc(p);
            if (d != null && d.isDirectory()) {
                for (DocumentFile k : d.listFiles()) {
                    JSObject it = new JSObject();
                    it.put("name", k.getName());
                    it.put("isDir", k.isDirectory());
                    it.put("size", k.isFile() ? k.length() : 0);
                    it.put("mtime", k.lastModified());
                    items.put(it);
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    @PluginMethod
    public void copyTree(PluginCall call) {
        String from = call.getString("from");
        String to = call.getString("to");
        try {
            copyAny(from, to, true);
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("复制失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void moveTree(PluginCall call) {
        String from = call.getString("from");
        String to = call.getString("to");
        File ff = resolveFile(from);
        File tf = resolveFile(to);
        if (ff != null && tf != null && !from.startsWith("saf:") && !to.startsWith("saf:")) {
            boolean ok = ff.renameTo(tf);
            if (ok) { call.resolve(new JSObject().put("ok", true)); return; }
        }
        try {
            copyAny(from, to, true);
            deleteAny(from);
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("移动失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deleteTree(PluginCall call) {
        String p = call.getString("path");
        deleteAny(p);
        call.resolve(new JSObject().put("ok", true));
    }

    private void copyAny(String from, String to, boolean top) throws Exception {
        DocumentFile df = resolveDoc(from);
        DocumentFile dt = resolveDoc(to);
        if (df != null) {
            if (df.isFile()) {
                File tf = resolveFile(to);
                if (tf != null) {
                    copyStream(getContext().getContentResolver().openInputStream(df.getUri()), new FileOutputStream(tf));
                } else if (dt != null) {
                    copyStream(getContext().getContentResolver().openInputStream(df.getUri()),
                            getContext().getContentResolver().openOutputStream(dt.getUri(), "wt"));
                }
            } else {
                if (dt != null) {
                    for (DocumentFile k : df.listFiles()) {
                        if (k.isDirectory()) {
                            DocumentFile sub = dt.findFile(k.getName());
                            if (sub == null) sub = dt.createDirectory(k.getName());
                            copyAny("saf:" + k.getUri().toString(), "saf:" + sub.getUri().toString(), false);
                        } else {
                            DocumentFile nf = dt.findFile(k.getName());
                            if (nf != null) nf.delete();
                            nf = dt.createFile("application/octet-stream", k.getName());
                            if (nf != null) {
                                copyStream(getContext().getContentResolver().openInputStream(k.getUri()),
                                        getContext().getContentResolver().openOutputStream(nf.getUri(), "wt"));
                            }
                        }
                    }
                } else {
                    File tdir = resolveFile(to);
                    if (!tdir.exists()) tdir.mkdirs();
                    for (DocumentFile k : df.listFiles()) {
                        if (k.isDirectory()) {
                            File sub = new File(tdir, k.getName());
                            sub.mkdirs();
                            copyAny("saf:" + k.getUri().toString(), sub.getAbsolutePath(), false);
                        } else {
                            copyStream(getContext().getContentResolver().openInputStream(k.getUri()),
                                    new FileOutputStream(new File(tdir, k.getName())));
                        }
                    }
                }
            }
            return;
        }
        File ff = resolveFile(from);
        if (ff != null) {
            if (ff.isFile()) {
                File tf = resolveFile(to);
                if (tf != null) {
                    if (tf.exists() && tf.isDirectory()) tf = new File(tf, ff.getName());
                    copyStream(new FileInputStream(ff), new FileOutputStream(tf));
                } else if (dt != null) {
                    copyStream(new FileInputStream(ff), getContext().getContentResolver().openOutputStream(dt.getUri(), "wt"));
                }
            } else {
                if (dt != null) {
                    for (File k : ff.listFiles()) {
                        if (k.isDirectory()) {
                            DocumentFile sub = dt.findFile(k.getName());
                            if (sub == null) sub = dt.createDirectory(k.getName());
                            copyAny(k.getAbsolutePath(), "saf:" + sub.getUri().toString(), false);
                        } else {
                            DocumentFile nf = dt.findFile(k.getName());
                            if (nf != null) nf.delete();
                            nf = dt.createFile("application/octet-stream", k.getName());
                            if (nf != null) {
                                copyStream(new FileInputStream(k),
                                        getContext().getContentResolver().openOutputStream(nf.getUri(), "wt"));
                            }
                        }
                    }
                } else {
                    File tdir = resolveFile(to);
                    if (!tdir.exists()) tdir.mkdirs();
                    for (File k : ff.listFiles()) {
                        copyAny(k.getAbsolutePath(), new File(tdir, k.getName()).getAbsolutePath(), false);
                    }
                }
            }
        }
    }

    private void copyStream(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[64 * 1024];
        int n;
        try {
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Exception e) { /* ignore */ }
            try { out.close(); } catch (Exception e) { /* ignore */ }
        }
    }

    private void deleteAny(String p) {
        File f = resolveFile(p);
        if (f != null && f.exists()) {
            if (f.isDirectory()) {
                File[] kids = f.listFiles();
                if (kids != null) for (File k : kids) deleteAny(k.getAbsolutePath());
            }
            f.delete();
            return;
        }
        DocumentFile d = resolveDoc(p);
        if (d != null) d.delete();
    }

    // ---------- 读写 ----------
    @PluginMethod
    public void readText(PluginCall call) {
        String p = call.getString("path");
        try {
            JSObject ret = new JSObject();
            ret.put("text", new String(readAllBytes(p), "UTF-8"));
            call.resolve(ret);
        } catch (Exception e) {
            call.resolve(new JSObject().put("text", JSObject.NULL));
        }
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        String p = call.getString("path");
        String text = call.getString("text", "");
        try {
            writeAllBytes(p, text.getBytes("UTF-8"));
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("写入失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readBase64(PluginCall call) {
        String p = call.getString("path");
        try {
            JSObject ret = new JSObject();
            ret.put("data", Base64.encodeToString(readAllBytes(p), Base64.NO_WRAP));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("读取失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeBase64(PluginCall call) {
        String p = call.getString("path");
        String data = call.getString("data", "");
        try {
            writeAllBytes(p, Base64.decode(data, Base64.NO_WRAP));
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("写入失败: " + e.getMessage());
        }
    }

    private byte[] readAllBytes(String p) throws Exception {
        DocumentFile d = resolveDoc(p);
        if (d != null && d.isFile()) {
            return readStream(getContext().getContentResolver().openInputStream(d.getUri()));
        }
        File f = resolveFile(p);
        if (f == null || !f.exists()) throw new FileNotFoundException(p);
        if (f.isDirectory()) throw new IOException("是目录");
        return readStream(new FileInputStream(f));
    }

    private void writeAllBytes(String p, byte[] data) throws Exception {
        DocumentFile d = resolveDoc(p);
        if (d != null) {
            OutputStream os = getContext().getContentResolver().openOutputStream(d.getUri(), "wt");
            os.write(data);
            os.close();
            return;
        }
        File f = resolveFile(p);
        if (f == null) throw new IOException("无法解析路径");
        File parent = f.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        FileOutputStream fos = new FileOutputStream(f);
        fos.write(data);
        fos.close();
    }

    private byte[] readStream(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[64 * 1024];
        int n;
        try {
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Exception e) { /* ignore */ }
        }
        return bos.toByteArray();
    }

    // ---------- 递归文件列表（供云端上传） ----------
    @PluginMethod
    public void listFiles(PluginCall call) {
        String p = call.getString("path");
        JSArray arr = new JSArray();
        collectFiles(p, "", arr);
        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }

    private void collectFiles(String p, String rel, JSArray arr) {
        File f = resolveFile(p);
        if (f != null) {
            if (f.isFile()) { arr.put(rel); return; }
            File[] kids = f.listFiles();
            if (kids == null) return;
            for (File k : kids) {
                String r = rel.isEmpty() ? k.getName() : rel + "/" + k.getName();
                collectFiles(k.getAbsolutePath(), r, arr);
            }
            return;
        }
        DocumentFile d = resolveDoc(p);
        if (d != null) {
            if (d.isFile()) { arr.put(rel); return; }
            for (DocumentFile k : d.listFiles()) {
                String r = rel.isEmpty() ? k.getName() : rel + "/" + k.getName();
                collectFiles("saf:" + k.getUri().toString(), r, arr);
            }
        }
    }

    // ---------- WebDAV（OkHttp：支持 MKCOL/PROPFIND 等非标准方法） ----------
    private OkHttpClient httpClient = null;

    private OkHttpClient client() {
        if (httpClient == null) {
            httpClient = new OkHttpClient.Builder()
                    .connectTimeout(30, TimeUnit.SECONDS)
                    .readTimeout(120, TimeUnit.SECONDS)
                    .writeTimeout(120, TimeUnit.SECONDS)
                    .followRedirects(false)
                    .build();
        }
        return httpClient;
    }

    @PluginMethod
    public void webdav(PluginCall call) {
        String method = call.getString("method", "GET");
        String url = call.getString("url");
        JSObject headers = call.getObject("headers");
        if (headers == null) headers = new JSObject();
        String bodyBase64 = call.getString("bodyBase64");
        try {
            byte[] bodyBytes = (bodyBase64 != null && !bodyBase64.isEmpty())
                    ? Base64.decode(bodyBase64, Base64.NO_WRAP) : null;
            Request.Builder rb = new Request.Builder().url(url);
            rb.method(method, bodyBytes != null ? RequestBody.create(null, bodyBytes) : null);
            java.util.Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headers.getString(k);
                if (v != null) rb.addHeader(k, v);
            }
            Response resp = client().newCall(rb.build()).execute();
            byte[] body = new byte[0];
            if (resp.body() != null) body = resp.body().bytes();
            JSObject ret = new JSObject();
            ret.put("status", resp.code());
            ret.put("bodyBase64", Base64.encodeToString(body, Base64.NO_WRAP));
            ret.put("bodyText", new String(body, "UTF-8"));
            resp.close();
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("网络请求失败: " + e.getMessage());
        }
    }

    // ---------- 打开目录 ----------
    @PluginMethod
    public void reveal(PluginCall call) {
        String p = call.getString("path");
        JSObject ret = new JSObject();
        if (p != null && p.startsWith("saf:")) {
            try {
                Uri uri = Uri.parse(p.substring(4));
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, uri);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getContext().startActivity(intent);
                ret.put("opened", true);
            } catch (Exception e) {
                ret.put("opened", false);
            }
            call.resolve(ret);
            return;
        }
        File f = resolveFile(p);
        if (f == null || !f.exists()) {
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }
        String full = f.getAbsolutePath();
        String extRoot = Environment.getExternalStorageDirectory().getAbsolutePath();
        if (full.startsWith(extRoot)) {
            try {
                String rel = full.substring(extRoot.length()).replace('\\', '/');
                if (rel.startsWith("/")) rel = rel.substring(1);
                Uri doc = DocumentsContract.buildTreeDocumentUri("com.android.externalstorage.documents", "primary:" + rel);
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, doc);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getContext().startActivity(intent);
                ret.put("opened", true);
            } catch (Exception e) {
                ret.put("opened", false);
            }
        } else {
            ret.put("opened", false); // 应用私有目录无法在系统文件管理器打开
        }
        call.resolve(ret);
    }
}
