package com.cadyard.snowcircle;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.AudioFormat;
import android.net.Uri;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.function.BooleanSupplier;

/** Decode the complete audio track offline into 5 ms transient features. */
final class AudioScan {
    static final int BINS=12000, LIMIT_US=60000000;
    private static int level(double value) {
        return (int)Math.round(Math.max(0,Math.min(255,(20*Math.log10(Math.max(0.0001,value))+80)*255/80)));
    }
    static byte[] read(Context context, Uri uri, BooleanSupplier cancelled) throws Exception {
        MediaExtractor extractor=new MediaExtractor();
        MediaCodec decoder=null;
        try {
            extractor.setDataSource(context,uri,null);
            MediaFormat format=null;
            for(int i=0;i<extractor.getTrackCount();i++){
                MediaFormat f=extractor.getTrackFormat(i);
                String mime=f.getString(MediaFormat.KEY_MIME);
                if(mime!=null&&mime.startsWith("audio/")){format=f;extractor.selectTrack(i);break;}
            }
            if(format==null)return new byte[0];
            int rate=format.getInteger(MediaFormat.KEY_SAMPLE_RATE), channels=format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            int encoding=AudioFormat.ENCODING_PCM_16BIT;
            decoder=MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            decoder.configure(format,null,null,0);decoder.start();
            double[] sum=new double[BINS],diff=new double[BINS],peak=new double[BINS];
            int[] n=new int[BINS]; double previous=0;
            int last=-1, used=0;boolean inDone=false,outDone=false;
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
            long deadline=System.nanoTime()+35000000000L;
            while(!outDone){
                if(cancelled.getAsBoolean())return null;
                if(System.nanoTime()>deadline)throw new IllegalStateException("audio decode timeout");
                if(!inDone){
                    int index=decoder.dequeueInputBuffer(5000);
                    if(index>=0){
                        ByteBuffer input=decoder.getInputBuffer(index);input.clear();
                        long pts=extractor.getSampleTime();int size=pts<0||pts>=LIMIT_US?-1:extractor.readSampleData(input,0);
                        if(size<0){decoder.queueInputBuffer(index,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);inDone=true;}
                        else{decoder.queueInputBuffer(index,0,size,pts,0);extractor.advance();}
                    }
                }
                int index=decoder.dequeueOutputBuffer(info,5000);
                if(index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                    MediaFormat f=decoder.getOutputFormat();
                    rate=f.getInteger(MediaFormat.KEY_SAMPLE_RATE);channels=f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    encoding=f.containsKey(MediaFormat.KEY_PCM_ENCODING)?f.getInteger(MediaFormat.KEY_PCM_ENCODING):AudioFormat.ENCODING_PCM_16BIT;
                    if(rate<=0||channels<=0||(encoding!=AudioFormat.ENCODING_PCM_16BIT&&encoding!=AudioFormat.ENCODING_PCM_FLOAT&&encoding!=AudioFormat.ENCODING_PCM_8BIT))throw new IllegalStateException("unsupported audio format");
                }else if(index>=0){
                    ByteBuffer buf=decoder.getOutputBuffer(index);
                    if(buf!=null&&info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                        buf.order(ByteOrder.nativeOrder());buf.position(info.offset);buf.limit(info.offset+info.size);
                        int sampleBytes=encoding==AudioFormat.ENCODING_PCM_FLOAT?4:encoding==AudioFormat.ENCODING_PCM_8BIT?1:2;
                        int k=0;
                        while(buf.remaining()>=sampleBytes*channels){
                            double x=0, strongest=0;
                            for(int c=0;c<channels;c++){
                                double sample=encoding==AudioFormat.ENCODING_PCM_FLOAT?buf.getFloat():encoding==AudioFormat.ENCODING_PCM_8BIT?((buf.get()&255)-128)/128.0:buf.getShort()/32768.0;
                                if(Math.abs(sample)>Math.abs(strongest))strongest=sample;x+=sample;
                            }
                            x/=channels;if(Math.abs(x)<Math.abs(strongest)*.25)x=strongest;
                            long time=info.presentationTimeUs+(long)k++*1000000/rate;
                            int bin=(int)(time/5000);if(time<0||bin>=BINS)continue;
                            if(last<0||bin-last>1||bin<last)previous=x;
                            double delta=x-previous;previous=x;last=bin;used=Math.max(used,bin+1);
                            sum[bin]+=x*x;diff[bin]+=delta*delta;peak[bin]=Math.max(peak[bin],Math.abs(strongest));n[bin]++;
                        }
                    }
                    outDone=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                    decoder.releaseOutputBuffer(index,false);
                }
            }
            byte[] data=new byte[used*3];
            for(int i=0;i<used;i++)if(n[i]>0){
                double rms=Math.sqrt(sum[i]/n[i]),sharp=Math.sqrt(diff[i]/n[i])/(rms+0.00001);
                data[i*3]=(byte)level(rms);data[i*3+1]=(byte)level(peak[i]);data[i*3+2]=(byte)Math.round(Math.min(2,sharp)*127.5);
            }
            return data;
        }finally{
            if(decoder!=null){try{decoder.stop();}catch(Exception ignored){}try{decoder.release();}catch(Exception ignored){}}
            extractor.release();
        }
    }
}
