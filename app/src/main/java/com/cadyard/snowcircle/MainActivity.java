package com.cadyard.snowcircle;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.media.MediaMetadataRetriever;
import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.view.WindowManager;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> chooser;
    private static final int WEB_PERMISSIONS=11, FILE_PICKER=12, NATIVE_PERMISSIONS=13, NATIVE_CAPTURE=14;
    private volatile boolean nativeCaptureRequested=false;
    private boolean imagePicker=false;
    private volatile Uri selectedVideoUri;
    private volatile int audioGeneration,frameGeneration;
    private final ExecutorService audioExecutor=Executors.newSingleThreadExecutor();
    private final ExecutorService frameExecutor=Executors.newSingleThreadExecutor();
    private void callback(String script){runOnUiThread(()->{if(web!=null&&!isDestroyed())web.evaluateJavascript(script,null);});}
    private void setSelectedVideo(Uri uri){selectedVideoUri=uri;audioGeneration++;frameGeneration++;}
    private void scanAudio(int request){
        final Uri uri=selectedVideoUri;final int g=++audioGeneration;
        audioExecutor.execute(()->{
            if(g!=audioGeneration)return;
            String value="",error="";
            try{
                if(uri==null)throw new IllegalStateException();
                byte[] audio=AudioScan.read(this,uri,()->g!=audioGeneration||Thread.currentThread().isInterrupted());
                if(audio==null||g!=audioGeneration)return;
                if(audio.length==0)error="В видео нет звуковой дорожки.";
                else value=Base64.encodeToString(audio,Base64.NO_WRAP);
            }catch(Exception e){error="Не удалось прочитать звук. Выбери момент вручную.";}
            if(g==audioGeneration)callback("window.onSnowAudio("+request+","+JSONObject.quote(value)+","+JSONObject.quote(error)+")");
        });
    }
    private void scanFrames(int request,int job,String json){
        final Uri uri=selectedVideoUri;final int g=++frameGeneration;
        frameExecutor.execute(()->{
            if(g!=frameGeneration||uri==null)return;
            JSONArray frames=new JSONArray();
            MediaMetadataRetriever retriever=new MediaMetadataRetriever();
            try{
                retriever.setDataSource(this,uri);
                JSONArray times=new JSONArray(json);
                for(int i=0;i<Math.min(12,times.length());i++){
                    if(g!=frameGeneration)return;
                    double seconds=Math.max(0,Math.min(59.999,times.getDouble(i)));
                    Bitmap bitmap=retriever.getScaledFrameAtTime((long)(seconds*1000000),MediaMetadataRetriever.OPTION_CLOSEST,120,120);
                    if(bitmap==null){frames.put("");continue;}
                    try{
                        ByteArrayOutputStream out=new ByteArrayOutputStream();
                        bitmap.compress(Bitmap.CompressFormat.JPEG,68,out);
                        frames.put(Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP));
                    }finally{bitmap.recycle();}
                }
            }catch(Exception ignored){}finally{try{retriever.release();}catch(Exception ignored){}}
            if(g==frameGeneration)callback("window.onSnowFrames("+request+","+job+","+frames.toString()+")");
        });
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web=new WebView(this);
        web.setBackgroundColor(0xff101522);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return !isLocal(r.getUrl());}
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                Uri u=r.getUrl();
                if(!isLocal(u))return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new HashMap<>(),new java.io.ByteArrayInputStream(new byte[0]));
                String path=u.getPath(); if(path==null||path.equals("/"))path="/index.html";
                if(path.contains(".."))return null;
                try {
                    InputStream stream=getAssets().open(path.substring(1));
                    String type=mime(path);
                    Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-cache");
                    return new WebResourceResponse(type,type.startsWith("text/")||type.equals("application/javascript")?"UTF-8":null,200,"OK",headers,stream);
                }catch(Exception e){
                    return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",new HashMap<>(),new java.io.ByteArrayInputStream(new byte[0]));
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest r){
                runOnUiThread(()->{
                    if(!isLocal(r.getOrigin())){r.deny();return;}
                    if(pendingPermission!=null){pendingPermission.deny();}
                    pendingPermission=r;
                    ArrayList<String> missing=new ArrayList<>();
                    for(String resource:r.getResources()){
                        String p=permissionFor(resource);
                        if(p!=null&&checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED&&!missing.contains(p))missing.add(p);
                    }
                    if(missing.isEmpty()) grantPending();
                    else requestPermissions(missing.toArray(new String[0]),WEB_PERMISSIONS);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest r){runOnUiThread(()->{if(pendingPermission==r)pendingPermission=null;});}
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);chooser=callback;
                imagePicker=false;
                String[] accepts=params.getAcceptTypes();
                if(accepts!=null)for(String accept:accepts)if(accept!=null&&accept.toLowerCase(java.util.Locale.ROOT).contains("image/"))imagePicker=true;
                if(nativeCaptureRequested||params.isCaptureEnabled()){
                    nativeCaptureRequested=false;openNativeCapture();return true;
                }
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.setType(imagePicker?"image/*":"video/*");i.addCategory(Intent.CATEGORY_OPENABLE);
                try{startActivityForResult(i,FILE_PICKER);return true;}catch(Exception e){chooser.onReceiveValue(null);chooser=null;return false;}
            }
        });
        web.addJavascriptInterface(new ExportBridge(),"AndroidSnow");
        setContentView(web);
        web.loadUrl("https://"+HOST+"/index.html");
    }
    private static boolean isLocal(Uri u){return u!=null&&"https".equals(u.getScheme())&&HOST.equals(u.getHost());}
    private static String permissionFor(String r){
        if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r))return Manifest.permission.CAMERA;
        if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r))return Manifest.permission.RECORD_AUDIO;
        return null;
    }
    private void grantPending(){
        if(pendingPermission==null)return;
        PermissionRequest r=pendingPermission;pendingPermission=null;ArrayList<String> allowed=new ArrayList<>();
        for(String resource:r.getResources()){String p=permissionFor(resource);if(p!=null&&checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED)allowed.add(resource);}
        if(allowed.isEmpty())r.deny();else r.grant(allowed.toArray(new String[0]));
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] results){
        super.onRequestPermissionsResult(code,p,results);if(code==WEB_PERMISSIONS)grantPending();
        else if(code==NATIVE_PERMISSIONS)launchNativeCapture();
    }
    private void openNativeCapture(){
        ArrayList<String> missing=new ArrayList<>();
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)missing.add(Manifest.permission.CAMERA);
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)missing.add(Manifest.permission.RECORD_AUDIO);
        if(missing.isEmpty())launchNativeCapture();
        else requestPermissions(missing.toArray(new String[0]),NATIVE_PERMISSIONS);
    }
    private void launchNativeCapture(){
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){captureFailed("Разреши доступ к камере в настройках Android.");return;}
        try{startActivityForResult(new Intent(this,CaptureActivity.class),NATIVE_CAPTURE);}
        catch(Exception e){captureFailed("Не удалось открыть камеру Android.");}
    }
    private void captureFailed(String error){
        if(chooser!=null){ValueCallback<Uri[]> cb=chooser;chooser=null;cb.onReceiveValue(null);}
        if(web!=null)web.evaluateJavascript("window.onNativeCaptureError("+org.json.JSONObject.quote(error)+")",null);
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==NATIVE_CAPTURE){
            if(result==RESULT_OK&&data!=null&&data.getData()!=null&&chooser!=null){
                setSelectedVideo(data.getData());ValueCallback<Uri[]> cb=chooser;chooser=null;cb.onReceiveValue(new Uri[]{data.getData()});
            }else captureFailed(data!=null&&data.hasExtra("error")?data.getStringExtra("error"):"Запись отменена.");
            return;
        }
        if(request==FILE_PICKER&&chooser!=null){ValueCallback<Uri[]> cb=chooser;chooser=null;Uri chosen=result==RESULT_OK&&data!=null?data.getData():null;if(chosen!=null&&!imagePicker)setSelectedVideo(chosen);imagePicker=false;cb.onReceiveValue(chosen==null?null:new Uri[]{chosen});}
    }
    private static String mime(String p){
        if(p.endsWith(".html"))return "text/html";if(p.endsWith(".css"))return "text/css";if(p.endsWith(".js"))return "application/javascript";
        if(p.endsWith(".wasm"))return "application/wasm";if(p.endsWith(".png"))return "image/png";if(p.endsWith(".webp"))return "image/webp";if(p.endsWith(".ogg"))return "audio/ogg";if(p.endsWith(".json"))return "application/json";
        return "application/octet-stream";
    }
    public final class ExportBridge {
        private Uri uri;
        private OutputStream out;
        private String mime;
        @JavascriptInterface public void armNativeCapture(){nativeCaptureRequested=true;}
        @JavascriptInterface public void analyzeAudio(int request){scanAudio(request);}
        @JavascriptInterface public void requestFrames(int request,int job,String times){scanFrames(request,job,times);}
        @JavascriptInterface public synchronized String beginExport(String name,String mimeType){
            try {
                abortExport();
                mime="video/webm".equals(mimeType)?"video/webm":"video/mp4";
                String safe=name.replaceAll("[^A-Za-z0-9._-]","_");
                if(safe.length()>100)safe=safe.substring(0,100);
                if(!safe.endsWith(".mp4")&&!safe.endsWith(".webm"))safe+=".mp4";
                ContentValues values=new ContentValues();
                values.put(MediaStore.Video.Media.DISPLAY_NAME,safe);values.put(MediaStore.Video.Media.MIME_TYPE,mime);
                values.put(MediaStore.Video.Media.RELATIVE_PATH,"Movies/SnowCircle");values.put(MediaStore.Video.Media.IS_PENDING,1);
                uri=getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI,values);
                if(uri==null)throw new IllegalStateException("MediaStore unavailable");
                out=getContentResolver().openOutputStream(uri,"w");
                if(out==null)throw new IllegalStateException("File unavailable");
                return "";
            }catch(Exception e){abortExport();return "Не удалось создать видео";}
        }
        @JavascriptInterface public synchronized String appendChunk(String b64){
            try{if(out==null)throw new IllegalStateException();out.write(Base64.decode(b64,Base64.DEFAULT));return "";}
            catch(Exception e){abortExport();return "Не удалось записать видео";}
        }
        @JavascriptInterface public synchronized String finishExport(boolean share){
            try {
                if(out==null||uri==null)throw new IllegalStateException();
                out.close();out=null;
                ContentValues values=new ContentValues();values.put(MediaStore.Video.Media.IS_PENDING,0);
                getContentResolver().update(uri,values,null,null);
                Uri saved=uri;String savedMime=mime;uri=null;
                if(share)runOnUiThread(()->{
                    Intent send=new Intent(Intent.ACTION_SEND);send.setType(savedMime);
                    send.putExtra(Intent.EXTRA_STREAM,saved);send.setClipData(android.content.ClipData.newRawUri("SnowCircle",saved));send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send,"Поделиться видео"));
                });
                else runOnUiThread(()->Toast.makeText(MainActivity.this,"Сохранено в Movies/SnowCircle",Toast.LENGTH_LONG).show());
                return "";
            }catch(Exception e){abortExport();return "Не удалось сохранить видео";}
        }
        @JavascriptInterface public synchronized void abortExport(){
            try{if(out!=null)out.close();}catch(Exception ignored){} out=null;
            try{if(uri!=null)getContentResolver().delete(uri,null,null);}catch(Exception ignored){} uri=null;
        }
    }
    @Override protected void onPause(){super.onPause();if(web!=null)web.onPause();}
    @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();}
    @Override protected void onDestroy(){audioGeneration++;frameGeneration++;audioExecutor.shutdownNow();frameExecutor.shutdownNow();if(web!=null){web.removeJavascriptInterface("AndroidSnow");web.destroy();web=null;}super.onDestroy();}
}
