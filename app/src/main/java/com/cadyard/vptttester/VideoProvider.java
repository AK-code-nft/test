package com.cadyard.vptttester;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

public final class VideoProvider extends ContentProvider {
    static final String AUTHORITY = "com.cadyard.vptttester.v2.video";
    @Override public boolean onCreate() { return true; }
    private File file(Uri uri) {
        List<String> s = uri.getPathSegments();
        if (!AUTHORITY.equals(uri.getAuthority()) || s.size()!=3 || !"share".equals(s.get(0))
            || !s.get(1).matches("[a-f0-9]{32}") ||
            !("ViberTest.vptt".equals(s.get(2)) || "ViberTest.mp4".equals(s.get(2)))) {
            throw new IllegalArgumentException("Invalid URI");
        }
        return new File(new File(getContext().getCacheDir(), "clips"), s.get(1) + ".bin");
    }
    @Override public String getType(Uri uri) { file(uri); return "video/mp4"; }
    @Override public Cursor query(Uri uri, String[] projection, String sel, String[] args, String order) {
        File f = file(uri);
        String[] columns = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor c = new MatrixCursor(columns);
        if (!f.isFile()) return c;
        Object[] values = new Object[columns.length];
        for (int i=0;i<columns.length;i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) values[i] = uri.getLastPathSegment();
            else if (OpenableColumns.SIZE.equals(columns[i])) values[i] = f.length();
            else if ("mime_type".equals(columns[i])) values[i] = "video/mp4";
        }
        c.addRow(values); return c;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException(); }
}
