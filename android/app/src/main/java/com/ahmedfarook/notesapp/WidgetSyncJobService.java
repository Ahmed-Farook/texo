package com.ahmedfarook.notesapp;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

/**
 * Runs the widget's cloud sync as a job. It must not run inside a broadcast (goAsync): Android delivers
 * an app's broadcasts one at a time, so the next widget tap would wait for the network to finish.
 */
public class WidgetSyncJobService extends JobService {

    private static final int JOB_ID = 7001;

    /** Scheduling again replaces the waiting job, so a burst of taps ends in a single sync. */
    static void schedule(Context context, long delayMs) {
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, WidgetSyncJobService.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(delayMs)
                    .build());
        } catch (Exception e) {
            Log.w("WidgetSyncJob", "Could not schedule widget sync", e);
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        WidgetTaskOps.refreshListsIfPending(this);
        WidgetCloudSyncHelper.syncAsync(this, needsRetry -> jobFinished(params, needsRetry));
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true; // edits stay queued until uploaded, so running again is safe
    }
}
