package com.grehful.aptprice;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import java.util.Calendar;

/**
 * 자동 업데이트 예약.
 * 정한 시간이 되면 알림을 띄우고, 알림을 누르면 앱이 열리며 전체 업데이트를 시작한다.
 * (안드로이드는 앱이 닫혀 있을 때 화면을 몰래 띄우는 것을 막기 때문에 알림을 거친다)
 */
public class AutoUpdate extends BroadcastReceiver {
    static final String ACTION = "com.grehful.aptprice.AUTO";
    private static final long DAY = 24L * 60 * 60 * 1000;
    private static final int FLAG_IMMUTABLE = 0x04000000; // PendingIntent.FLAG_IMMUTABLE (API 23)
    private static final String CHANNEL = "auto_update";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("sched", Context.MODE_PRIVATE);
    }

    /** 설정 저장 후 다음 시각을 새로 잡는다 */
    static void save(Context c, boolean on, int h, int m, int days) {
        if (days < 1) days = 1;
        long next = firstAfter(System.currentTimeMillis(), h, m);
        prefs(c).edit().putBoolean("on", on).putInt("h", h).putInt("m", m).putInt("days", days)
                .putLong("next", on ? next : 0).apply();
        schedule(c);
    }

    static String json(Context c) {
        SharedPreferences p = prefs(c);
        return "{\"on\":" + p.getBoolean("on", false) + ",\"h\":" + p.getInt("h", 7) + ",\"m\":" + p.getInt("m", 0)
                + ",\"days\":" + p.getInt("days", 1) + ",\"next\":" + p.getLong("next", 0) + "}";
    }

    /** now 이후 가장 가까운 h:m */
    private static long firstAfter(long now, int h, int m) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(now);
        cal.set(Calendar.HOUR_OF_DAY, h);
        cal.set(Calendar.MINUTE, m);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        long t = cal.getTimeInMillis();
        if (t <= now) t += DAY;
        return t;
    }

    private static PendingIntent alarmIntent(Context c) {
        Intent i = new Intent(c, AutoUpdate.class).setAction(ACTION);
        return PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
    }

    static void schedule(Context c) {
        SharedPreferences p = prefs(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = alarmIntent(c);
        am.cancel(pi);
        if (!p.getBoolean("on", false)) return;
        long next = p.getLong("next", 0);
        long now = System.currentTimeMillis();
        int days = Math.max(1, p.getInt("days", 1));
        if (next <= 0) next = firstAfter(now, p.getInt("h", 7), p.getInt("m", 0));
        while (next <= now) next += days * DAY;
        p.edit().putLong("next", next).apply();
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (ACTION.equals(a)) {
            notifyUpdate(c);
            SharedPreferences p = prefs(c);
            int days = Math.max(1, p.getInt("days", 1));
            p.edit().putLong("next", p.getLong("next", System.currentTimeMillis()) + days * DAY).apply();
        }
        schedule(c); // 부팅 후에도, 알림 뒤에도 다음 시각을 다시 잡는다
    }

    @SuppressWarnings("deprecation")
    private static void notifyUpdate(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                // NotificationChannel 은 API 26 이라 이름으로 찾아 만든다
                Class<?> ch = Class.forName("android.app.NotificationChannel");
                Object channel = ch.getConstructor(String.class, CharSequence.class, int.class)
                        .newInstance(CHANNEL, "자동 업데이트", 3 /* IMPORTANCE_DEFAULT */);
                NotificationManager.class.getMethod("createNotificationChannel", ch).invoke(nm, channel);
                b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, CHANNEL);
            } else {
                b = new Notification.Builder(c);
            }
            Intent open = new Intent(c, MainActivity.class).putExtra("auto", true)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE);
            b.setSmallIcon(android.R.drawable.stat_notify_sync)
                    .setContentTitle("단지 시세 업데이트 시간이에요")
                    .setContentText("눌러서 관심 단지 가격을 최신으로 받아요")
                    .setContentIntent(pi)
                    .setAutoCancel(true);
            nm.notify(1, b.build());
        } catch (Throwable ignored) {
        }
    }
}
