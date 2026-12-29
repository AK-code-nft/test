package com.cadyard.snowcircle;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.Surface;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.ComponentActivity;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.video.FileOutputOptions;
import androidx.camera.video.FallbackStrategy;
import androidx.camera.video.PendingRecording;
import androidx.camera.video.Quality;
import androidx.camera.video.QualitySelector;
import androidx.camera.video.Recorder;
import androidx.camera.video.Recording;
import androidx.camera.video.VideoCapture;
import androidx.camera.video.VideoRecordEvent;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.util.UUID;
import java.util.Locale;

public final class CaptureActivity extends ComponentActivity {
    private static final long LIMIT_MS=60_000L;
    private static final int BG=0xff101522, PANEL=0xff222d40, LIGHT=0xffb3deff;
    private PreviewView previewView;
    private FrameLayout previewCircle;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private TextView clock, hint;
    private Button record, flip, cancel;
    private ProcessCameraProvider provider;
    private VideoCapture<Recorder> videoCapture;
    private Recording recording;
    private File output;
    private boolean front=true, stopping=false, discard=false, switching=false, cameraReady=false;
    private int bindGeneration=0;
    private int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private GradientDrawable rounded(int c, int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(c);d.setCornerRadius(dp(radius));return d;
    }
    private TextView label(String t,int size,int color){
        TextView v=new TextView(this);v.setText(t);v.setTextColor(color);v.setTextSize(size);v.setGravity(Gravity.CENTER);return v;
    }
    private Button button(String text,int bg,int color){
        Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setTextSize(17);b.setTypeface(Typeface.DEFAULT,Typeface.BOLD);b.setTextColor(color);b.setBackground(rounded(bg,16));b.setMinHeight(dp(54));return b;
    }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(BG);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(16),dp(12),dp(16),dp(16));root.setGravity(Gravity.CENTER_HORIZONTAL);root.setBackgroundColor(BG);
        TextView title=label("SnowCircle",23,Color.WHITE);title.setTypeface(Typeface.DEFAULT,Typeface.BOLD);root.addView(title,new LinearLayout.LayoutParams(-1,dp(48)));
        FrameLayout stage=new FrameLayout(this);
        root.addView(stage,new LinearLayout.LayoutParams(-1,0,1));
        FrameLayout circle=new FrameLayout(this);previewCircle=circle;circle.setBackground(rounded(PANEL,1000));circle.setClipToOutline(true);
        circle.setOutlineProvider(new ViewOutlineProvider(){@Override public void getOutline(View view,Outline outline){outline.setOval(0,0,view.getWidth(),view.getHeight());}});
        createPreview();
        stage.addView(circle,new FrameLayout.LayoutParams(0,0,Gravity.CENTER));
        stage.addOnLayoutChangeListener((v,l,t,r,bt,ol,ot,orr,ob)->{
            int size=Math.min(r-l,bt-t);
            if(size>0&&(circle.getLayoutParams().width!=size||circle.getLayoutParams().height!=size)){
                FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(size,size,Gravity.CENTER);circle.setLayoutParams(lp);
            }
        });
        clock=label("00:00 / 01:00",22,LIGHT);clock.setTypeface(Typeface.MONOSPACE,Typeface.BOLD);root.addView(clock,new LinearLayout.LayoutParams(-1,dp(45)));
        hint=label("Открываю камеру…",16,0xffc7d4e5);root.addView(hint,new LinearLayout.LayoutParams(-1,dp(68)));
        record=button("●  Начать запись",LIGHT,BG);record.setEnabled(false);root.addView(record,new LinearLayout.LayoutParams(-1,dp(60)));
        LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.HORIZONTAL);LinearLayout.LayoutParams rowLp=new LinearLayout.LayoutParams(-1,dp(54));rowLp.topMargin=dp(10);root.addView(row,rowLp);
        flip=button("↻  Задняя",PANEL,Color.WHITE);flip.setEnabled(false);LinearLayout.LayoutParams left=new LinearLayout.LayoutParams(0,-1,1);left.rightMargin=dp(8);row.addView(flip,left);
        cancel=button("Отмена",PANEL,Color.WHITE);row.addView(cancel,new LinearLayout.LayoutParams(0,-1,1));
        setContentView(root);
        record.setOnClickListener(v->{if(recording==null)startRecording();else stopRecording(false);});
        flip.setOnClickListener(v->{if(recording==null&&provider!=null&&!switching)bind(!front,true);});
        cancel.setOnClickListener(v->cancelCapture());
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){fail("Нет разрешения на камеру.");return;}
        ListenableFuture<ProcessCameraProvider> ready=ProcessCameraProvider.getInstance(this);
        ready.addListener(()->{
            if(isFinishing()||isDestroyed())return;
            try{
                provider=ready.get();
                front=getPreferences(MODE_PRIVATE).getBoolean("front",true);
                if(!provider.hasCamera(front?CameraSelector.DEFAULT_FRONT_CAMERA:CameraSelector.DEFAULT_BACK_CAMERA))front=!front;
                bind(front,false);
            }
            catch(Exception e){fail("Не удалось запустить камеру: "+e.getClass().getSimpleName());}
        },ContextCompat.getMainExecutor(this));
    }
    private void createPreview(){
        if(previewView!=null){
            previewView.getPreviewStreamState().removeObservers(this);
            previewCircle.removeView(previewView);
        }
        previewView=new PreviewView(this);
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        previewView.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        previewCircle.addView(previewView,new FrameLayout.LayoutParams(-1,-1));
    }
    private void bind(boolean requestedFront,boolean isSwitch){
        if(provider==null||recording!=null||isFinishing()||isDestroyed())return;
        final boolean previous=front;
        final int generation=++bindGeneration;
        switching=true;cameraReady=false;record.setEnabled(false);flip.setEnabled(false);
        hint.setText(requestedFront?"Открываю переднюю камеру…":"Открываю заднюю камеру…");
        try{
            CameraSelector requested=requestedFront?CameraSelector.DEFAULT_FRONT_CAMERA:CameraSelector.DEFAULT_BACK_CAMERA;
            if(!provider.hasCamera(requested))throw new IllegalStateException("Нет такой камеры");
            provider.unbindAll();createPreview();
        }catch(Exception e){recoverBind(previous,requestedFront,isSwitch,generation);return;}
        // Let Camera2 release the previous session and give PreviewView a new surface.
        previewView.post(()->ui.postDelayed(()->attemptBind(requestedFront,previous,isSwitch,generation,Quality.HD,false),isSwitch?260:70));
    }
    private void attemptBind(boolean requestedFront,boolean previous,boolean isSwitch,int generation,Quality quality,boolean retry){
        if(generation!=bindGeneration||isFinishing()||isDestroyed())return;
        try{
            provider.unbindAll();
            CameraSelector selector=requestedFront?CameraSelector.DEFAULT_FRONT_CAMERA:CameraSelector.DEFAULT_BACK_CAMERA;
            int rotation=previewView.getDisplay()==null?Surface.ROTATION_0:previewView.getDisplay().getRotation();
            Preview preview=new Preview.Builder().setTargetRotation(rotation).build();
            preview.setSurfaceProvider(previewView.getSurfaceProvider());
            Recorder recorder=new Recorder.Builder().setQualitySelector(QualitySelector.from(quality,FallbackStrategy.lowerQualityOrHigherThan(quality))).build();
            videoCapture=VideoCapture.withOutput(recorder);videoCapture.setTargetRotation(rotation);
            provider.bindToLifecycle(this,selector,preview,videoCapture);
            front=requestedFront;flip.setText(front?"↻  Задняя":"↻  Передняя");
            getPreferences(MODE_PRIVATE).edit().putBoolean("front",front).apply();
            previewView.getPreviewStreamState().observe(this,stream->{
                if(generation!=bindGeneration||isFinishing()||recording!=null)return;
                if(stream==PreviewView.StreamState.STREAMING){
                    switching=false;cameraReady=true;record.setEnabled(true);enableFlip();
                    boolean audio=checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;
                    hint.setText((front?"Передняя камера":"Задняя камера")+(audio?" · Щёлкни пальцами при записи.":" · Микрофон недоступен."));
                }
            });
            // A stalled preview remains recoverable rather than leaving controls disabled.
            ui.postDelayed(()->{
                if(generation!=bindGeneration||!switching||isFinishing()||isDestroyed())return;
                if(!retry){previewView.getPreviewStreamState().removeObservers(this);attemptBind(requestedFront,previous,isSwitch,generation,Quality.SD,true);}
                else recoverBind(previous,requestedFront,isSwitch,generation);
            },4500);
        }catch(Exception e){
            if(!retry)ui.postDelayed(()->attemptBind(requestedFront,previous,isSwitch,generation,Quality.SD,true),220);
            else recoverBind(previous,requestedFront,isSwitch,generation);
        }
    }
    private void enableFlip(){
        try{flip.setEnabled(!switching&&recording==null&&provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA)&&provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA));}
        catch(Exception e){flip.setEnabled(false);}
    }
    private void recoverBind(boolean previous,boolean requestedFront,boolean isSwitch,int generation){
        if(generation!=bindGeneration||isFinishing()||isDestroyed())return;
        if(isSwitch&&previous!=requestedFront){front=previous;bind(previous,false);return;}
        switching=false;cameraReady=false;record.setEnabled(false);enableFlip();
        hint.setText("Не удалось открыть камеру. Попробуй другую.");
    }
    private void startRecording(){
        if(videoCapture==null||recording!=null||!cameraReady||switching)return;
        try{
            File dir=new File(getCacheDir(),"snowcircle-captures");
            if(!dir.exists()&&!dir.mkdirs())throw new IllegalStateException("Нет папки записи");
            // Remove stale captures without touching the latest recording.
            File[] old=dir.listFiles();
            if(old!=null)for(File f:old)if(f.lastModified()<System.currentTimeMillis()-24L*60*60*1000)f.delete();
            output=new File(dir,UUID.randomUUID()+".mp4");
            FileOutputOptions options=new FileOutputOptions.Builder(output).setDurationLimitMillis(LIMIT_MS).build();
            PendingRecording pending=videoCapture.getOutput().prepareRecording(this,options);
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)pending=pending.withAudioEnabled();
            discard=false;stopping=false;record.setEnabled(false);flip.setEnabled(false);flip.setText("Камера зафиксирована");
            recording=pending.start(ContextCompat.getMainExecutor(this),event->{
                if(event instanceof VideoRecordEvent.Start){if(!stopping){record.setText("■  Закончить");record.setEnabled(true);hint.setText("Запись идёт. Щёлкни пальцами!");}}
                long seconds=Math.min(60,event.getRecordingStats().getRecordedDurationNanos()/1_000_000_000L);
                clock.setText(String.format(Locale.ROOT,"%02d:%02d / 01:00",seconds/60,seconds%60));
                if(event instanceof VideoRecordEvent.Finalize){
                    VideoRecordEvent.Finalize end=(VideoRecordEvent.Finalize)event;recording=null;
                    if(discard){if(output!=null)output.delete();finish();return;}
                    if((!end.hasError()||end.getError()==VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED)&&output!=null&&output.length()>0){
                        Intent result=new Intent();result.setData(FileProvider.getUriForFile(this,getPackageName()+".captures",output));result.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);setResult(RESULT_OK,result);finish();
                    }else{if(output!=null)output.delete();fail("Ошибка записи: "+end.getError());}
                }
            });
        }catch(Exception e){if(output!=null)output.delete();fail("Не удалось начать запись: "+e.getClass().getSimpleName());}
    }
    private void stopRecording(boolean cancelIt){
        if(recording==null||stopping)return;
        discard=cancelIt;stopping=true;record.setEnabled(false);cancel.setEnabled(false);hint.setText("Сохраняю видео…");recording.stop();
    }
    private void cancelCapture(){if(recording!=null){stopRecording(true);}else{setResult(RESULT_CANCELED);finish();}}
    private void fail(String message){Intent data=new Intent();data.putExtra("error",message);setResult(RESULT_CANCELED,data);finish();}
    @Override public void onBackPressed(){cancelCapture();}
    @Override protected void onDestroy(){ui.removeCallbacksAndMessages(null);super.onDestroy();}
    @Override protected void onStop(){if(recording!=null&&!stopping)stopRecording(false);super.onStop();}
}
