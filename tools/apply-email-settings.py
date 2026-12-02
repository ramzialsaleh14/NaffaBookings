#!/usr/bin/env python3
"""Point Supabase Auth at a real SMTP sender and install the branded email template.

Template editing is blocked on free-tier projects that still use Supabase's
default sender ("entitlement_required"), and that default sender refuses to
deliver to anyone outside the project's team. Configuring SMTP unlocks both.

Usage (dry run first, it prints the payload and touches nothing):

    python tools/apply-email-settings.py --dry-run \
        --host smtp-relay.brevo.com --user you@example.com --password xsmtpsib-... \
        --from-email bookings@yourdomain.com --from-name "Naffa Tennis Academy"

Then drop --dry-run. The access token comes from SUPABASE_ACCESS_TOKEN or --token.
Add --confirm email to switch confirmation back on once mail is actually arriving
(it blocks sign-ups until the customer clicks the link or enters the code).
"""

import argparse
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

API = "https://api.supabase.com/v1/projects/{ref}/config/auth"
DEFAULT_REF = "ssyfekvrjmvqmkhlepsu"
DEFAULT_TEMPLATE = pathlib.Path(__file__).resolve().parent.parent / "emails" / "confirmation.html"


def build_payload(args):
    template = pathlib.Path(args.template).read_text(encoding="utf-8")
    payload = {
        "smtp_host": args.host,
        "smtp_port": str(args.port),
        "smtp_user": args.user,
        "smtp_pass": args.password,
        "smtp_admin_email": args.from_email,
        "smtp_sender_name": args.from_name,
        "mailer_subjects_confirmation": args.subject,
        "mailer_templates_confirmation_content": template,
        # Auth ships with 2 emails/hour, which starves a booking site.
        "rate_limit_email_sent": args.rate_limit,
    }
    if args.confirm == "email":
        payload["mailer_autoconfirm"] = False
    elif args.confirm == "off":
        payload["mailer_autoconfirm"] = True
    return payload


def send(ref, token, payload):
    request = urllib.request.Request(
        API.format(ref=ref),
        data=json.dumps(payload).encode("utf-8"),
        method="PATCH",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")
        print("Supabase rejected the change (HTTP %s):\n%s" % (error.code, detail), file=sys.stderr)
        raise SystemExit(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ref", default=DEFAULT_REF)
    parser.add_argument("--token", default=os.environ.get("SUPABASE_ACCESS_TOKEN"))
    parser.add_argument("--host", required=True, help="SMTP host, e.g. smtp-relay.brevo.com")
    parser.add_argument("--port", default=587, type=int)
    parser.add_argument("--user", required=True, help="SMTP login (usually the sender email)")
    parser.add_argument("--password", required=True, help="SMTP key/password from the provider")
    parser.add_argument("--from-email", required=True, help="From address shown to customers")
    parser.add_argument("--from-name", default="Naffa Tennis Academy")
    parser.add_argument("--subject", default="Confirm your Naffa Tennis Academy account")
    parser.add_argument("--rate-limit", type=int, default=30,
                        help="Auth emails allowed per hour (Supabase ships with 2)")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    parser.add_argument("--confirm", choices=("email", "off", "keep"), default="keep",
                        help="'email' = require confirmation, 'off' = let them book immediately")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    payload = build_payload(args)

    if args.dry_run:
        shown = dict(payload)
        shown["smtp_pass"] = "***" if args.password else ""
        shown["mailer_templates_confirmation_content"] = "%d bytes of HTML" % len(payload["mailer_templates_confirmation_content"])
        print(json.dumps(shown, indent=2))
        return

    if not args.token:
        print("No access token: pass --token or set SUPABASE_ACCESS_TOKEN.", file=sys.stderr)
        raise SystemExit(1)

    config = send(args.ref, args.token, payload)
    print("SMTP       %s:%s as %s" % (config.get("smtp_host"), config.get("smtp_port"), config.get("smtp_user")))
    print("From       %s <%s>" % (config.get("smtp_sender_name"), config.get("smtp_admin_email")))
    print("Subject    %s" % config.get("mailer_subjects_confirmation"))
    print("Confirm    %s" % ("off (autoconfirm)" if config.get("mailer_autoconfirm") else "email required"))
    print("Rate limit %s emails/hour" % config.get("rate_limit_email_sent"))
    print("Template   %s" % ("installed" if config.get("mailer_templates_confirmation_content") else "unchanged"))


if __name__ == "__main__":
    main()
