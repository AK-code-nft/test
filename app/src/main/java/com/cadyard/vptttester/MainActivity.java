package com.cadyard.vptttester;

import android.app.Activity;
import android.os.Bundle;
import android.content.ClipData;
import android.content.ContentValues;
import android.provider.MediaStore;
import android.os.Environment;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.database.Cursor;
import android.view.View;
import android.widget.*;
import android.graphics.Color;
import java.io.*;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final int PICK = 42;
    private static final long MAX = 128L*1024L*1024L;
    private TextView status;
    private Button pick, vptt, mp4, original, downloads;
    private Uri source;
    private String sourceName;
    private String id;
    private boolean importing;
    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(24),dp(40),dp(24),dp(20)); l.setBackgroundColor(Color.rgb(20,22,28));
        TextView title = text("Viber VPTT Test 2",24); l.addView(title);
        TextView info = text("Выберите исходный кружок или MP4. Файл передаётся без перекодирования.",16); l.addView(info);
        pick = button("Выбрать файл"); l.addView(pick); pick.setOnClickListener(v -> choose());
        status = text("Файл не выбран",14); l.addView(status);
        vptt = button("1. VPTT — явное разрешение"); l.addView(vptt); vptt.setOnClickListener(v -> send(true));
        original = button("2. VPTT — исходный файл"); l.addView(original); original.setOnClickListener(v -> sendOriginal());
        downloads = button("3. VPTT — копия в Загрузки"); l.addView(downloads); downloads.setOnClickListener(v -> sendDownloads());
        mp4 = button("4. Контроль — обычное MP4"); l.addView(mp4); mp4.setOnClickListener(v -> send(false));
        l.addView(text("Испытайте 1, 2 и 3 с исходным .vptt. Вариант 3 сохранит локальную копию в «Загрузки/VPTT Test».",15));
        ScrollView scroll = new ScrollView(this); scroll.addView(l); setContentView(scroll);
        if (b != null) {
            String saved = b.getString("id");
            if (saved != null && saved.matches("[a-f0-9]{32}") && new File(dir(),saved+".bin").isFile()) {
                id = saved; status.setText("Файл готов к отправке");
                sourceName = b.getString("sourceName");
                String rawSource = b.getString("source"); if(rawSource!=null)source=Uri.parse(rawSource);
            }
        }
        ready();
    }
    private File dir() { return new File(getCacheDir(),"clips"); }
    private int dp(int x) { return Math.round(x*getResources().getDisplayMetrics().density); }
    private TextView text(String s,int size) {
        TextView t=new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(Color.WHITE);
        t.setPadding(0,dp(8),0,dp(8)); return t;
    }
    private Button button(String s) { Button b=new Button(this);b.setText(s);b.setAllCaps(false);return b; }
    private void ready() { pick.setEnabled(!importing); vptt.setEnabled(id!=null&&!importing); mp4.setEnabled(id!=null&&!importing); original.setEnabled(id!=null&&source!=null&&!importing); downloads.setEnabled(id!=null&&!importing); }
    private void choose() {
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT); i.setType("*/*"); i.addCategory(Intent.CATEGORY_OPENABLE); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(i,PICK);
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("id",id); b.putString("sourceName",sourceName); b.putString("source", source==null?null:source.toString()); }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request!=PICK||result!=RESULT_OK||data==null||data.getData()==null)return;
        Uri src=data.getData(); try {getContentResolver().takePersistableUriPermission(src,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(Exception ignored){} importing=true; ready(); status.setText("Подготовка файла…");
        new Thread(() -> {
            String key=UUID.randomUUID().toString().replace("-","");
            File output=new File(dir(),key+".bin");
            try {
                String name="Видео";
                try(Cursor c=getContentResolver().query(src,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)) {
                    if(c!=null&&c.moveToFirst()&&c.getString(0)!=null)name=c.getString(0);
                } catch(Exception ignored){}
                if(!dir().exists()&&!dir().mkdirs())throw new IOException("Нет доступа к кэшу");
                long bytes=0;
                try(InputStream in=getContentResolver().openInputStream(src);OutputStream out=new FileOutputStream(output)) {
                    if(in==null)throw new IOException("Файл недоступен");
                    byte[] buf=new byte[65536];int n;
                    while((n=in.read(buf))!=-1) { bytes+=n;if(bytes>MAX)throw new IOException("Файл больше 128 МБ");out.write(buf,0,n); }
                }
                if(bytes<12)throw new IOException("Пустой или неполный файл");
                try(RandomAccessFile r=new RandomAccessFile(output,"r")){
                    r.seek(4);if(r.readInt()!=0x66747970)throw new IOException("Нужен MP4 или VPTT");
                }
                final String selectedName=name;
                final String message=name+" • "+String.format(java.util.Locale.US,"%.2f",bytes/1048576.0)+" МБ";
                runOnUiThread(() -> { id=key; source=src; sourceName=selectedName; status.setText(message);importing=false;ready(); });
            } catch(Exception e) {
                output.delete();
                final String message=e.getMessage()==null?"Ошибка чтения":e.getMessage();
                runOnUiThread(() -> {status.setText(message);importing=false;ready();});
            }
        }).start();
    }
    private void send(boolean asVptt) {
        if(id==null)return;
        Uri uri=new Uri.Builder().scheme("content").authority(VideoProvider.AUTHORITY).appendPath("share").appendPath(id)
            .appendPath(asVptt?"ViberTest.vptt":"ViberTest.mp4").build();
        sendUri(uri,true);
    }
    private void sendOriginal() {
        if(source==null)return;
        if(sourceName==null || !sourceName.toLowerCase(java.util.Locale.ROOT).endsWith(".vptt")) {
            Toast.makeText(this,"Выберите исходный файл с расширением .vptt",Toast.LENGTH_LONG).show(); return;
        }
        sendUri(source,true);
    }
    private void sendDownloads() {
        if(id==null)return;
        importing=true;ready();status.setText("Создаю копию в Загрузках…");
        final String key=id;
        new Thread(() -> {
            Uri saved=null;
            try {
                ContentValues values=new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME,"ViberTest_"+System.currentTimeMillis()+".vptt");
                values.put(MediaStore.Downloads.MIME_TYPE,"application/octet-stream");
                values.put(MediaStore.Downloads.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/VPTT Test");
                values.put(MediaStore.Downloads.IS_PENDING,1);
                saved=getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
                if(saved==null)throw new IOException("Не удалось создать файл");
                try(InputStream in=new FileInputStream(new File(dir(),key+".bin"));OutputStream out=getContentResolver().openOutputStream(saved,"w")) {
                    if(out==null)throw new IOException("Нет доступа к файлу");
                    byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
                }
                ContentValues done=new ContentValues();done.put(MediaStore.Downloads.IS_PENDING,0);getContentResolver().update(saved,done,null,null);
                String filename=null;try(Cursor c=getContentResolver().query(saved,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)) {if(c!=null&&c.moveToFirst())filename=c.getString(0);}
                if(filename==null||!filename.toLowerCase(java.util.Locale.ROOT).endsWith(".vptt"))throw new IOException("Android изменил расширение файла");
                final Uri result=saved;final String display=filename;
                runOnUiThread(() -> {importing=false;ready();status.setText("Копия: "+display);sendUri(result,true);});
            }catch(Exception e){if(saved!=null)try{getContentResolver().delete(saved,null,null);}catch(Exception ignored){}
                final String msg=e.getMessage();runOnUiThread(() -> {importing=false;ready();status.setText(msg==null?"Ошибка при создании копии":msg);});}
        }).start();
    }
    private void sendUri(Uri uri,boolean explicitGrant) {
        if(explicitGrant)try {grantUriPermission("com.viber.voip",uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(Exception e){Toast.makeText(this,"Явное разрешение недоступно; пробую стандартное",Toast.LENGTH_SHORT).show();}
        Intent send=new Intent(Intent.ACTION_SEND);
        send.setPackage("com.viber.voip");
        send.setType("video/mp4");
        send.putExtra(Intent.EXTRA_STREAM,uri);
        send.setClipData(ClipData.newRawUri("Viber video",uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {startActivity(send);}
        catch(ActivityNotFoundException|SecurityException e){Toast.makeText(this,"Viber не принимает прямую отправку видео или не установлен",Toast.LENGTH_LONG).show();}
    }
}
