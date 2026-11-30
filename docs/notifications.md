# Notifications

Use `notification-open` for OS notification taps. It owns delivery, parsing,
process-local deduplication, startup readiness, and native acknowledgement.
Keep agent and workspace navigation in their existing navigation modules.
Import the pure API from `@/notification-open` and the app-shell component from
`@/notification-open/react`; senders must not load the React routing runtime.

Agent payloads name a host and agent. Ignore their workspace hint when opening:
the agent can move after a notification is sent. Use `navigateToAgent`, which
uses the current store record or the agent route to resolve the workspace from
the host. Terminal payloads name their workspace and use `navigateToWorkspace`.
Plugin payloads carry `kind: "plugin"`, `serverId`, `pluginId`, `notificationId`,
and optional `open` and `data`; `openPluginNotification` in
`packages/app/src/plugins/notification-open.ts` waits up to 8 seconds for the
target host's plugin catalog to settle on cold launch, runs registered
`client.onNotificationOpen` handlers with caught error isolation, and falls back
to declarative `open` (`agent`, `workspace`, `screen`) or the host root route.

See [agent targets and deferred opens](expo-router.md#agent-targets) for route
ownership and workspace recovery. Per-device two-knob notification preferences
(`@getpaseo/protocol/notification-preferences`) sync with mobile push tokens via
`register_push_token` (gated on `server_info.features.pushNotificationPreferences`)
so the daemon filters Expo pushes per token, while desktop and web clients filter
in-app OS notifications locally before calling `sendOsNotification`. Notification
generation and presence remain daemon concerns; client presenters localize known
English fallback bodies and ACP question suffixes via `localizeNotificationBody`
(`packages/app/src/contexts/session-notifications.ts`) before displaying.

## iOS in-app attention

An active, connected iOS app can present a local system notification banner (with
sound and tap routing through `notification-open`) for an agent or terminal event
without an APNs token or paid push entitlement, falling back to an in-app toast
when system notification permission is unavailable. Only local notifications
tagged with `paseoLocalForegroundBanner: true` show a foreground banner and
sound; remote foreground pushes stay silent in Notification Center. This uses
the existing owned attention observation and the daemon's single `shouldNotify`
recipient. Check the device's event switches and the focused agent or terminal
before presenting; don't replay attention on reconnect or after leaving the app.

The optional `client_heartbeat.foregroundNotifications` field lets the daemon
consider an opted-in iPhone while its screen is still active, even after the
user-activity timestamp ages out. Recent heartbeat receipt is proof of a live
foreground candidate, not user interaction for recipient ranking. Older hosts
ignore the field and retain their existing presence window. This path does not
run in the background or on the lock screen.

## Mobile push registration

A system notification permission and a daemon subscription are separate. On iOS,
Paseo first asks APNs for a device token, exchanges it with Expo, then registers
with the connected daemon. A zero active subscription count explains why the
host skipped delivery; it does not identify which registration step failed.
On iOS, open **Settings → Notifications → Push registration** and read the
status for the connected host. Ask for the status text, not a log export. A
registration request on this screen does not confirm that the host received it:
the current request has no acknowledgement. Check `Registered push token` on the
host before diagnosing delivery. The screen shows only fixed status labels,
and the diagnostic state stays in memory. Do not collect raw Expo errors: they
may contain response bodies. Pausing notifications hides the live status but
still syncs the pause to hosts that support mobile push preferences.

For a sideloaded iOS build, check the effective `aps-environment` entitlement
of the re-signed app. Inspecting the unsigned IPA cannot establish it. A pending
APNs request alone does not establish a signing failure. A native rejection that
names `aps-environment` points to signing, before the Expo exchange. Enabling
`remote-notification` background mode does not grant the push entitlement.

## Native delivery

Keep the router instance at module scope. Android's `singleTask` Activity can
finish on Back while its JS context remains alive. A React ref is lost when the
root remounts; process-local handled IDs must survive that remount.

Clear `lastNotificationResponse` after dispatch. Reading a launch response does
not acknowledge it. Without clearing it, a later Activity launch can reopen the
old agent.

With expo-notifications 57, Android also replays its pending response list to
new native listeners. Clearing the last response does not drain that list.
Deduplication covers listener registration within one JS context. A development
JS reload creates another context and can replay a cold-launch response; do not
add persisted handled IDs to compensate. Recheck this limitation when upgrading
expo-notifications.

iOS drains pending responses when its delegate first handles them. Push data
read by Expo arrives under `userInfo.body`; simulator payloads must match:

```json
{
  "aps": { "alert": { "title": "Agent finished", "body": "Open the agent" }, "sound": "default" },
  "body": {
    "serverId": "host",
    "workspaceId": "workspace",
    "agentId": "agent",
    "reason": "finished"
  }
}
```

An Android FCM launch intent needs `google.message_id` and a JSON `body` extra.
An arbitrary Activity launch with data extras does not exercise Expo's FCM path.

Foreground pushes remain in Notification Center without a banner or sound.
This preserves notifications sent with stale presence information.

Native clients have no DOM events, so presence comes from `@/hooks/native-user-activity`: touches on the root `GestureHandlerRootView` and edits in the native `EditingTextInput` refresh `lastActivityAt`. Touches inside a native `Modal` open a separate window and do not reach the root.

## Startup and verification

Wait for the root navigator, host registry, remembered selection, and startup
redirects before handing off a tap. A compact agent route must demand the host's
directory itself; its sidebar can be closed for the entire cold launch.

Verify warm and cold taps, stale and missing workspace hints, two distinct taps,
and Android Back followed by launcher reopen or a different notification tap. Check the focused tab and every
workspace's saved layout, since a foreign pinned tab survives navigation.
Use the daemon's payload shape on both iOS and Android; a browser event alone
does not test native replay or acknowledgement.

Existing foreign pins belong to the reconciliation fix in
[#6900](https://github.com/getpaseo/paseo/issues/6900). Desktop main-process window
selection is tracked separately in
[#6875](https://github.com/getpaseo/paseo/issues/6875).
