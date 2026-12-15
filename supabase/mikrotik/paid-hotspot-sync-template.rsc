# K NET paid and managed HotSpot sync update for RouterOS 6.
# Keep MAC addresses in RouterOS format; the HTTPS endpoint normalizes their case.
# Replace the router token placeholder with your existing token before importing this file.
# This updates the existing script and keeps its existing 30 second scheduler.
# Keep the edited file private; do not commit it or post screenshots of it.

/system script set [find where name="knet-paid-hotspot-sync"] policy=read,write,policy,test,sensitive source={
    :local knetSync do={
    :local apiUrl "https://ntzjqrqsliywvyzmqzpd.supabase.co/functions/v1/hotspot-router-sync"
    :local routerToken "REPLACE_WITH_HOTSPOT_ROUTER_TOKEN"
    :local supabaseKey "REPLACE_WITH_SUPABASE_PUBLISHABLE_KEY"
    :local requestHeader ("apikey: " . $supabaseKey . ",x-router-token: " . $routerToken)

    :foreach activeId in=[/ip hotspot active find] do={
        :local activeUsername [/ip hotspot active get $activeId user]
        :local userIds [/ip hotspot user find where name=$activeUsername]
        :if ([:len $userIds] > 0) do={
            :local userComment [/ip hotspot user get [:pick $userIds 0] comment]
            :local commentMarker [:find $userComment "K NET payment "]
            :local accessType "payment"
            :if ([:typeof $commentMarker] = "nil") do={ :set commentMarker [:find $userComment "K NET managed "]; :set accessType "managed" }
            :if ($commentMarker = 0) do={
                :local activationId [:pick $userComment 14 [:len $userComment]]
                :local activeMac [/ip hotspot active get $activeId mac-address]
                :local activeIp [/ip hotspot active get $activeId address]
                :do {
                    :local heartbeat [/tool fetch url=($apiUrl . "?action=complete&activation_id=" . $activationId . "&access_type=" . $accessType . "&mac=" . $activeMac . "&ip=" . $activeIp) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
                    :if ((($heartbeat->"status") != "finished") || (($heartbeat->"data") != "OK")) do={
                        :log warning "K NET HotSpot sync: active session heartbeat was rejected"
                    }
                } on-error={
                    :log warning "K NET HotSpot sync: active session heartbeat failed"
                }
            }
        }
    }

    :local revokeResponse [/tool fetch url=($apiUrl . "?action=claim-revoke") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
    :if ((($revokeResponse->"status") = "finished") && (($revokeResponse->"data") != "NONE")) do={
        :local revokeLine ($revokeResponse->"data")
        :local splitAt [:find $revokeLine "|"]
        :if ([:typeof $splitAt] != "nil") do={
            :local revokeId [:pick $revokeLine 0 $splitAt]
            :local revokeUser [:pick $revokeLine ($splitAt + 1) [:len $revokeLine]]
            /ip hotspot active remove [find where user=$revokeUser]
            /ip hotspot user set [find where name=$revokeUser] disabled=yes
            :local revokeAck [/tool fetch url=($apiUrl . "?action=revoke-ready&activation_id=" . $revokeId) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
            :if ((($revokeAck->"status") != "finished") || (($revokeAck->"data") != "OK")) do={ :log warning "K NET HotSpot sync: revoke acknowledgement failed" }
        }
    }

    :local response [/tool fetch url=($apiUrl . "?action=claim") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]

    :if (($response->"status") != "finished") do={
        :log warning "K NET HotSpot sync: claim request failed"
        :return false
    }

    :local line ($response->"data")
    :if ($line = "NONE") do={ :return false }

    :local p1 [:find $line "|"]
    :if ([:typeof $p1] = "nil") do={ :log error "K NET HotSpot sync: invalid activation response"; :return false }
    :local activationId [:pick $line 0 $p1]
    :local rest1 [:pick $line ($p1 + 1) [:len $line]]

    :local p2 [:find $rest1 "|"]
    :if ([:typeof $p2] = "nil") do={ :log error "K NET HotSpot sync: invalid username field"; :return false }
    :local username [:pick $rest1 0 $p2]
    :local rest2 [:pick $rest1 ($p2 + 1) [:len $rest1]]

    :local p3 [:find $rest2 "|"]
    :if ([:typeof $p3] = "nil") do={ :log error "K NET HotSpot sync: invalid password field"; :return false }
    :local password [:pick $rest2 0 $p3]
    :local rest3 [:pick $rest2 ($p3 + 1) [:len $rest2]]

    :local p4 [:find $rest3 "|"]
    :if ([:typeof $p4] = "nil") do={ :log error "K NET HotSpot sync: invalid duration field"; :return false }
    :local duration [:pick $rest3 0 $p4]
    :local rest4 [:pick $rest3 ($p4 + 1) [:len $rest3]]
    :local p5 [:find $rest4 "|"]
    :if ([:typeof $p5] = "nil") do={ :log error "K NET HotSpot sync: invalid device limit field"; :return false }
    :local sharedUsers [:tonum [:pick $rest4 0 $p5]]
    :local rest5 [:pick $rest4 ($p5 + 1) [:len $rest4]]
    :local p6 [:find $rest5 "|"]
    :if ([:typeof $p6] = "nil") do={ :log error "K NET HotSpot sync: invalid rate limit field"; :return false }
    :local rateLimit [:pick $rest5 0 $p6]
    :local clientMac [:pick $rest5 ($p6 + 1) [:len $rest5]]
    :local p7 [:find $clientMac "|"]
    :if ([:typeof $p7] = "nil") do={ :log error "K NET HotSpot sync: invalid access type field"; :return false }
    :local accessType [:pick $clientMac ($p7 + 1) [:len $clientMac]]
    :set clientMac [:pick $clientMac 0 $p7]
    :local profileName ("knet-" . [:pick $activationId 0 12])

    :local profileIds [/ip hotspot user profile find where name=$profileName]
    :local profileReady true
    :do {
        :if ([:len $profileIds] = 0) do={
            /ip hotspot user profile add name=$profileName shared-users=$sharedUsers rate-limit=$rateLimit
        } else={
            /ip hotspot user profile set [:pick $profileIds 0] shared-users=$sharedUsers rate-limit=$rateLimit
        }
    } on-error={
        :set profileReady false
    }
    :if ($profileReady = false) do={
        :log error "K NET HotSpot sync: profile provisioning failed"
        /tool fetch url=($apiUrl . "?action=fail&activation_id=" . $activationId . "&access_type=" . $accessType . "&reason=profile_error") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes
        :return false
    }

    :local userIds [/ip hotspot user find where name=$username]
    :local provisioned true
    :local userComment ("K NET " . $accessType . " " . $activationId)
    :do {
        :if ([:len $userIds] = 0) do={
            :if ($duration = "permanent") do={
                /ip hotspot user add name=$username password=$password profile=$profileName comment=$userComment
            } else={
                /ip hotspot user add name=$username password=$password limit-uptime=$duration profile=$profileName comment=$userComment
            }
        } else={
            :local userId [:pick $userIds 0]
            :local existingComment [/ip hotspot user get $userId comment]
            :if ($duration = "permanent") do={
                /ip hotspot user set $userId password=$password limit-uptime=0s profile=$profileName disabled=no comment=$userComment
            } else={
                /ip hotspot user set $userId password=$password limit-uptime=$duration profile=$profileName disabled=no comment=$userComment
            }
        }
    } on-error={
        :set provisioned false
    }
    :if ($provisioned = false) do={
        :log error "K NET HotSpot sync: user provisioning failed"
        /tool fetch url=($apiUrl . "?action=fail&activation_id=" . $activationId . "&access_type=" . $accessType . "&reason=user_error") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes
        :return false
    }
    :if ([:len [/ip hotspot user find where name=$username]] = 0) do={
        :log error "K NET HotSpot sync: provisioned user was not found"
        /tool fetch url=($apiUrl . "?action=fail&activation_id=" . $activationId . "&access_type=" . $accessType . "&reason=user_error") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes
        :return false
    }

    :local ready [/tool fetch url=($apiUrl . "?action=ready&activation_id=" . $activationId . "&access_type=" . $accessType) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
    :if ((($ready->"status") != "finished") || (($ready->"data") != "OK")) do={
        :log warning "K NET HotSpot sync: user created; ready acknowledgement failed"
        :return false
    }

    :local activeIds [/ip hotspot active find where user=$username]
    :if ([:len $activeIds] = 0) do={
        :log info "K NET HotSpot sync: waiting for customer login"
        :return false
    }
    :local sessionVerified false
    :foreach activeId in=$activeIds do={
        :if ($sessionVerified = false) do={
            :local activeMac [/ip hotspot active get $activeId mac-address]
            :local activeIp [/ip hotspot active get $activeId address]
            :local acknowledgement [/tool fetch url=($apiUrl . "?action=complete&activation_id=" . $activationId . "&access_type=" . $accessType . "&mac=" . $activeMac . "&ip=" . $activeIp) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
            :if ((($acknowledgement->"status") = "finished") && (($acknowledgement->"data") = "OK")) do={
                :set sessionVerified true
                :log info "K NET HotSpot sync: MikroTik active session verified"
            } else={
                :log warning "K NET HotSpot sync: active session acknowledgement was rejected"
            }
        }
    }
    :if ($sessionVerified = false) do={
        :log warning "K NET HotSpot sync: no active session matched this paid account"
    }
    }
    $knetSync
}
