# K NET PPPoE account removal worker.
# Set the URL and token to the same project and HOTSPOT_ROUTER_TOKEN as the main sync script.
:local apiUrl "https://YOUR_PROJECT_REF.supabase.co/functions/v1/hotspot-router-sync"
:local routerToken "REPLACE_WITH_THE_EXISTING_HOTSPOT_ROUTER_TOKEN"
:local requestHeader ("x-router-token:" . $routerToken)

:local claimResponse ""
:local claimFailed false
:do {
    :set claimResponse [/tool fetch url=($apiUrl . "?action=claim-pppoe-account-deletion") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
} on-error={
    :set claimFailed true
}
:if ($claimFailed = true) do={
    :log warning "K NET PPPoE removal: claim request failed"
    :return
}
:if (($claimResponse->"status") != "finished") do={
    :log warning "K NET PPPoE removal: claim failed"
    :return
}

:local accountLine ($claimResponse->"data")
:if ($accountLine = "NONE") do={ :return }
:local separator [:find $accountLine "|"]
:if ([:typeof $separator] = "nil") do={
    :log error "K NET PPPoE removal: invalid account response"
    :return
}
:local accountId [:pick $accountLine 0 $separator]
:local username [:pick $accountLine ($separator + 1) [:len $accountLine]]
:if (($accountId = "") || ($username = "")) do={
    :log error "K NET PPPoE removal: missing account ID or username"
    :return
}

:local accountComment ("K NET PPPoE " . $accountId)
:local managedSecretIds [/ppp secret find where comment=$accountComment]
:local usernameSecretIds [/ppp secret find where name=$username]
:local removalFailed false
:do {
    :if ([:len $managedSecretIds] = 0) do={
        :if ([:len $usernameSecretIds] > 0) do={
            :set removalFailed true
        } else={
            /ppp active remove [find where name=$username]
        }
    } else={
        :foreach secretId in=$managedSecretIds do={
            :local oldUsername [/ppp secret get $secretId name]
            /ppp active remove [find where name=$oldUsername]
            /ppp secret remove $secretId
        }
    }
} on-error={
    :set removalFailed true
}

:if ($removalFailed = true) do={
    :log error "K NET PPPoE removal: router could not remove the managed secret"
    :do {
        /tool fetch url=($apiUrl . "?action=pppoe-account-delete-fail&account_id=" . $accountId . "&reason=routeros_error") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes
    } on-error={
        :log warning "K NET PPPoE removal: could not report removal failure"
    }
    :return
}

:local deletionAck ""
:local ackFailed false
:do {
    :set deletionAck [/tool fetch url=($apiUrl . "?action=pppoe-account-deleted&account_id=" . $accountId) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
} on-error={
    :set ackFailed true
}
:if ($ackFailed = true) do={
    :log warning "K NET PPPoE removal: router secret removed but confirmation request failed"
    :return
}
:if ((($deletionAck->"status") != "finished") || (($deletionAck->"data") != "OK")) do={
    :log warning "K NET PPPoE removal: router secret removed but confirmation failed"
    :return
}
:log info "K NET PPPoE removal: account secret removed and confirmed"
