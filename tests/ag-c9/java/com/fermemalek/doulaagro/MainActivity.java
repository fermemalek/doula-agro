package com.fermemalek.doulaagro;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.fermemalek.notification.FmAlarmPlugin;
import com.fermemalek.notification.FmBackupDocumentsPlugin;
public final class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle state){
    registerPlugin(FmAlarmPlugin.class);
    registerPlugin(FmBackupDocumentsPlugin.class);
    super.onCreate(state);
  }
}
