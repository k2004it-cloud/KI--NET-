# K NET paid HotSpot sync template for RouterOS 6.
# Replace the router token placeholder before importing this file.
# Keep the edited file private; do not commit it or post screenshots of it.

/system script add name="knet-paid-hotspot-sync" policy=read,write,policy,test,sensitive source={
    :local apiUrl "https://ntzjqrqsliywvyzmqzpd.supabase.co/functions/v1/hotspot-router-sync"
    :local routerToken "REPLACE_WITH_HOTSPOT_ROUTER_TOKEN"
    :local supabaseKey "REPLACE_WITH_SUPABASE_PUBLISHABLE_KEY"
    :local requestHeader ("apikey: " . $supabaseKey . ",x-router-token: " . $routerToken)
    :local response [/tool fetch url=($apiUrl . "?action=claim") http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]

    :if (($response->"status") != "finished") do={
        :log warning "K NET HotSpot sync: claim request failed"
        :return
    }

    :local line ($response->"data")
    :if ($line = "NONE") do={ :return }

    :local p1 [:find $line "|"]
    :if ([:typeof $p1] = "nil") do={ :log error "K NET HotSpot sync: invalid activation response"; :return }
    :local activationId [:pick $line 0 $p1]
    :local rest1 [:pick $line ($p1 + 1) [:len $line]]

    :local p2 [:find $rest1 "|"]
    :if ([:typeof $p2] = "nil") do={ :log error "K NET HotSpot sync: invalid username field"; :return }
    :local username [:pick $rest1 0 $p2]
    :local rest2 [:pick $rest1 ($p2 + 1) [:len $rest1]]

    :local p3 [:find $rest2 "|"]
    :if ([:typeof $p3] = "nil") do={ :log error "K NET HotSpot sync: invalid password field"; :return }
    :local password [:pick $rest2 0 $p3]
    :local rest3 [:pick $rest2 ($p3 + 1) [:len $rest2]]

    :local p4 [:find $rest3 "|"]
    :if ([:typeof $p4] = "nil") do={ :log error "K NET HotSpot sync: invalid duration field"; :return }
    :local duration [:pick $rest3 0 $p4]
    :local rest4 [:pick $rest3 ($p4 + 1) [:len $rest3]]
    :local p5 [:find $rest4 "|"]
    :if ([:typeof $p5] = "nil") do={ :log error "K NET HotSpot sync: invalid device limit field"; :return }
    :local sharedUsers [:tonum [:pick $rest4 0 $p5]]
    :local rateLimit [:pick $rest4 ($p5 + 1) [:len $rest4]]
    :local profileName ("knet-" . [:pick $activationId 0 12])

    :if ([:len [/ip hotspot user profile find where name=$profileName]] = 0) do={
        /ip hotspot user profile add name=$profileName shared-users=$sharedUsers rate-limit=$rateLimit
    }
    :if ([:len [/ip hotspot user find where name=$username]] = 0) do={
        /ip hotspot user add name=$username password=$password limit-uptime=$duration profile=$profileName comment=("K NET payment " . $activationId)
    }

    :local acknowledgement [/tool fetch url=($apiUrl . "?action=complete&activation_id=" . $activationId) http-method=get http-header-field=$requestHeader output=user as-value check-certificate=yes]
    :if ((($acknowledgement->"status") != "finished") || (($acknowledgement->"data") != "OK")) do={
        :log warning "K NET HotSpot sync: activation acknowledgement failed; it will retry"
    }
}

/system scheduler add name="knet-paid-hotspot-sync" interval=30s on-event="/system script run knet-paid-hotspot-sync" policy=read,write,policy,test,sensitive
