"""Build public One Human Family pages and feeds from approved listing data."""
import html
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from gkhn_world_language import inject
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent / 'god-knew-her-name-march-on-washington'
WORLD = ROOT / 'worldwide'
BASE = 'https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/'
REGISTRATION = BASE + 'attend/'
TITLE = 'God Knew Her Name March on Washington'
LOCALES = {
    'en': {
        'name': 'English', 'title': 'One Human Family Worldwide',
        'intro': 'Join the God Knew Her Name March on Washington in Washington, D.C., or take part in a free One Human Family gathering in your community.',
        'dc': 'The Washington gathering', 'dates': 'October 21 to 24, 2027',
        'program': 'Free Prayer Vigil on October 22 and free March and Rally on October 23. Dates and plans are subject to confirmation. The National Park Service permit application remains under review.',
        'register': 'Register for Washington (English)', 'host': 'Apply to host',
        'local': 'Find a local gathering', 'empty': 'No local gatherings are listed yet. Confirmed public gatherings will appear here by country and city.',
        'search': 'Search by city, region or country', 'no_match': 'No gatherings match your search.',
        'calendar': 'Subscribe to the event calendar', 'wash_calendar': 'Download planned Washington dates',
        'languages': 'Languages', 'skip': 'Skip to content', 'privacy': 'Privacy (English)',
    },
    'es': {
        'name': 'Español', 'title': 'Una familia humana en todo el mundo',
        'intro': 'Únete a God Knew Her Name March on Washington en Washington, D. C., o participa en un encuentro gratuito de One Human Family en tu comunidad.',
        'dc': 'El encuentro de Washington', 'dates': 'Del 21 al 24 de octubre de 2027',
        'program': 'Vigilia de oración gratuita el 22 de octubre y marcha y concentración gratuitas el 23 de octubre. Las fechas y los planes están sujetos a confirmación. La solicitud de permiso sigue bajo revisión del Servicio de Parques Nacionales.',
        'register': 'Inscríbete para Washington (en inglés)', 'host': 'Solicita organizar un encuentro',
        'local': 'Encuentra un encuentro cerca de ti', 'empty': 'Todavía no hay encuentros locales en el listado. Los encuentros públicos confirmados aparecerán aquí por país y ciudad.',
        'search': 'Busca por ciudad, región o país', 'no_match': 'No hay encuentros que coincidan con tu búsqueda.',
        'calendar': 'Suscríbete al calendario de eventos', 'wash_calendar': 'Descarga las fechas previstas en Washington',
        'languages': 'Idiomas', 'skip': 'Ir al contenido', 'privacy': 'Privacidad (en inglés)',
    },
    'fr': {
        'name': 'Français', 'title': 'Une seule famille humaine dans le monde',
        'intro': 'Rejoignez God Knew Her Name March on Washington à Washington, D.C., ou participez à une rencontre gratuite One Human Family dans votre communauté.',
        'dc': 'Le rassemblement de Washington', 'dates': 'Du 21 au 24 octobre 2027',
        'program': 'Veillée de prière gratuite le 22 octobre, marche et rassemblement gratuits le 23 octobre. Les dates et le programme restent à confirmer. La demande de permis est toujours à l’étude par le National Park Service.',
        'register': 'Inscription pour Washington (en anglais)', 'host': 'Proposer une rencontre',
        'local': 'Trouver une rencontre près de chez vous', 'empty': 'Aucune rencontre locale ne figure encore dans le répertoire. Les rencontres publiques confirmées seront affichées ici par pays et par ville.',
        'search': 'Rechercher par ville, région ou pays', 'no_match': 'Aucune rencontre ne correspond à votre recherche.',
        'calendar': 'S’abonner au calendrier des événements', 'wash_calendar': 'Télécharger les dates prévues à Washington',
        'languages': 'Langues', 'skip': 'Aller au contenu', 'privacy': 'Confidentialité (en anglais)',
    },
    'pt': {
        'name': 'Português', 'title': 'Uma só família humana no mundo inteiro',
        'intro': 'Junte-se à God Knew Her Name March on Washington em Washington, D.C., ou participe de um encontro gratuito One Human Family na sua comunidade.',
        'dc': 'O encontro de Washington', 'dates': 'De 21 a 24 de outubro de 2027',
        'program': 'Vigília de oração gratuita em 22 de outubro, marcha e concentração gratuitas em 23 de outubro. As datas e os planos estão sujeitos a confirmação. O pedido de autorização continua em análise pelo National Park Service.',
        'register': 'Inscreva-se para Washington (em inglês)', 'host': 'Candidate-se para organizar um encontro',
        'local': 'Encontre um encontro perto de você', 'empty': 'Ainda não há encontros locais na lista. Os encontros públicos confirmados aparecerão aqui por país e cidade.',
        'search': 'Pesquise por cidade, região ou país', 'no_match': 'Nenhum encontro corresponde à sua pesquisa.',
        'calendar': 'Assine o calendário de eventos', 'wash_calendar': 'Baixe as datas previstas em Washington',
        'languages': 'Idiomas', 'skip': 'Ir para o conteúdo', 'privacy': 'Privacidade (em inglês)',
    },
}


def escape(value):
    return html.escape(value, quote=True)


def locale_url(code):
    return BASE + 'worldwide/' + (code + '/' if code != 'en' else '')


def listings(records):
    # This source is public. Keep applications, private venues and contact data
    # in the coordinator's existing system and add only cleared public details.
    required = {'slug', 'name', 'city', 'region', 'country', 'country_code', 'time_zone',
                'venue', 'street_address', 'postal_code', 'start', 'end', 'description',
                'updated', 'publication'}
    slugs = set()
    for event in records:
        if set(event) != required or event['publication'] != 'approved-public':
            raise ValueError('The public registry accepts only approved public listing fields.')
        if not re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*', event['slug']) or event['slug'] in slugs:
            raise ValueError('Listing slugs must be unique and URL-safe.')
        slugs.add(event['slug'])
        for field in required - {'region', 'postal_code'}:
            if not isinstance(event[field], str) or not event[field].strip():
                raise ValueError(f'Missing public listing field: {field}')
        if not re.fullmatch('[A-Z]{2}', event['country_code']):
            raise ValueError('Country code must be two uppercase letters.')
        zone = ZoneInfo(event['time_zone'])
        start, end, updated = (datetime.fromisoformat(event[key]) for key in ('start', 'end', 'updated'))
        if any(value.tzinfo is None for value in (start, end, updated)) or end <= start:
            raise ValueError('Provide offset-aware dates and an end after the start.')
        if any(value.astimezone(zone).utcoffset() != value.utcoffset() for value in (start, end)):
            raise ValueError('Event offsets must match the venue time zone.')
        if start.astimezone(zone).date().isoformat() != '2027-10-23':
            raise ValueError('The gathering must start on the approved local event date.')
    return sorted(records, key=lambda event: (event['country'], event['city'], event['name']))


def page(code, title, summary, url, content, *, locale_links=False, schema=None):
    copy = LOCALES[code]
    alt = ''
    if locale_links:
        alt = '\n'.join(f'<link rel="alternate" hreflang="{lang}" href="{locale_url(lang)}">' for lang in LOCALES)
        alt += f'\n<link rel="alternate" hreflang="x-default" href="{locale_url("en")}">'
    markup = ''
    if schema:
        markup = '<script type="application/ld+json">' + json.dumps(schema, ensure_ascii=False).replace('<', '\\u003c') + '</script>'
    switch = ' '.join(f'<a lang="{lang}" hreflang="{lang}" href="{locale_url(lang)}"'
                      + (' aria-current="page"' if locale_links and code == lang else '')
                      + f'>{text["name"]}</a>' for lang, text in LOCALES.items())
    return f'''<!doctype html>
<html lang="{code}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)} | {TITLE}</title>
<meta name="description" content="{escape(summary)}">
<link rel="canonical" href="{url}">
{alt}
<link rel="stylesheet" href="{BASE}worldwide/worldwide.css">
<link rel="alternate" type="text/calendar" title="One Human Family" href="{BASE}worldwide/events.ics">
{markup}
</head>
<body>
<a class="skip" href="#content">{copy['skip']}</a>
<header><div class="wrap"><a class="brand" href="{BASE}">{TITLE}</a>
<nav aria-label="{copy['languages']}">{switch}</nav></div></header>
<main id="content" class="wrap">{content}</main>
<footer class="wrap"><a href="{BASE}privacy/">{copy['privacy']}</a></footer>
</body>
</html>
'''


def event_url(event):
    return BASE + 'worldwide/gatherings/' + event['slug'] + '/'


def location(event):
    return ', '.join(event[key] for key in ('city', 'region', 'country') if event[key])


def directory(code, records):
    t = LOCALES[code]
    rows = ''.join(
        f'<li data-listing><a href="{event_url(e)}">{escape(e["name"])}</a><span>{escape(location(e))}</span></li>'
        for e in records)
    search = f'''<label for="gathering-search">{t['search']}</label>
<input type="search" id="gathering-search" autocomplete="off">
<p id="no-results" hidden role="status">{t['no_match']}</p><ul id="gathering-list">{rows}</ul>
<script src="{BASE}worldwide/filter.js" defer></script>''' if rows else f'<p>{t["empty"]}</p>'
    host_url = BASE + 'host-a-gathering/' + ('?lang=' + code if code != 'en' else '')
    return f'''<h1>{t['title']}</h1>
<p class="lead">{t['intro']}</p>
<div class="panels">
<section aria-labelledby="dc"><h2 id="dc">{t['dc']}</h2>
<p class="date">{t['dates']}</p><p>{t['program']}</p>
<a class="action" href="{REGISTRATION}" hreflang="en">{t['register']}</a>
<p><a href="{BASE}worldwide/washington.ics" download>{t['wash_calendar']}</a></p></section>
<section aria-labelledby="local"><h2 id="local">{t['local']}</h2>{search}
<a class="action" href="{host_url}" hreflang="{code}">{t['host']}</a>
<p><a href="{BASE}worldwide/events.ics">{t['calendar']}</a></p></section>
</div>'''


def event_page(event):
    schema = {
        '@context': 'https://schema.org', '@type': 'Event', 'name': event['name'],
        'description': event['description'], 'url': event_url(event),
        'startDate': event['start'], 'endDate': event['end'],
        'eventAttendanceMode': 'https://schema.org/OfflineEventAttendanceMode',
        'eventStatus': 'https://schema.org/EventScheduled', 'isAccessibleForFree': True,
        'location': {'@type': 'Place', 'name': event['venue'], 'address': {
            '@type': 'PostalAddress', 'streetAddress': event['street_address'],
            'addressLocality': event['city'], 'addressRegion': event['region'],
            'postalCode': event['postal_code'], 'addressCountry': event['country_code']}},
    }
    t = datetime.fromisoformat(event['start'])
    end = datetime.fromisoformat(event['end'])
    date = t.strftime('%A, %B %d, %Y')
    times = f'{t:%-I:%M %p} to {end:%-I:%M %p %Z}' if t.date() == end.date() else f'{t:%-I:%M %p} to {end:%A, %-I:%M %p %Z}'
    return page('en', event['name'], event['description'], event_url(event), f'''
<h1>{escape(event['name'])}</h1><p class="lead">{escape(event['description'])}</p>
<p><time datetime="{escape(event['start'])}">{date}, {times}</time></p>
<p>{escape(event['venue'])}<br>{escape(event['street_address'])}<br>{escape(location(event))}</p>
<p>Free local gathering.</p><p><a href="{locale_url('en')}">Browse other locations</a></p>''', schema=schema)


def ics_text(value):
    return value.replace('\\', '\\\\').replace('\r\n', '\n').replace('\r', '\n').replace('\n', '\\n').replace(';', '\\;').replace(',', '\\,')


def utc(value):
    return datetime.fromisoformat(value).astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')


def fold(line):
    parts, part = [], ''
    for char in line:
        if len((part + char).encode('utf-8')) > 75:
            parts.append(part)
            part = ' '
        part += char
    return '\r\n'.join([*parts, part])


def calendar(records):
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GKHN//March and One Human Family//EN',
             'CALSCALE:GREGORIAN', 'X-WR-CALNAME:God Knew Her Name March on Washington']
    # Keep the source Washington entries tentative. The confirmed local event list may be empty.
    washington = re.sub(r'\r?\n[ \t]', '', (WORLD / 'washington.ics').read_bytes().decode())
    parts = re.findall(r'BEGIN:VEVENT\r?\n.*?\r?\nEND:VEVENT', washington, flags=re.DOTALL)
    if len(parts) != 2 or any('STATUS:TENTATIVE' not in event for event in parts):
        raise ValueError('Expected the two tentative Washington entries.')
    for part in parts:
        lines.extend(part.splitlines())
    for e in records:
        lines.extend(['BEGIN:VEVENT', f'UID:ohf-{e["slug"]}@lovinggracetechnologies.com',
                      f'DTSTAMP:{utc(e["updated"])}', f'DTSTART:{utc(e["start"])}', f'DTEND:{utc(e["end"])}',
                      f'SUMMARY:{ics_text(e["name"])}', f'LOCATION:{ics_text(e["venue"] + ", " + e["street_address"] + ", " + location(e))}',
                      f'DESCRIPTION:{ics_text(e["description"])}', f'URL:{event_url(e)}', 'STATUS:CONFIRMED', 'END:VEVENT'])
    return ('\r\n'.join(fold(line) for line in [*lines, 'END:VCALENDAR']) + '\r\n').encode()


def build():
    records = listings(json.loads((WORLD / 'gatherings.json').read_text(encoding='utf-8')))
    for code, copy in LOCALES.items():
        output = WORLD if code == 'en' else WORLD / code
        output.mkdir(parents=True, exist_ok=True)
        (output / 'index.html').write_text(inject(page(code, copy['title'], copy['intro'], locale_url(code),
                                                       directory(code, records), locale_links=True)), encoding='utf-8')
    (WORLD / 'events.ics').write_bytes(calendar(records))
    entries = [f'<url><loc>{locale_url(code)}</loc></url>' for code in LOCALES]
    for event in records:
        output = WORLD / 'gatherings' / event['slug']
        output.mkdir(parents=True, exist_ok=True)
        (output / 'index.html').write_text(inject(event_page(event)), encoding='utf-8')
        entries.append(f'<url><loc>{event_url(event)}</loc></url>')
    stale = (WORLD / 'gatherings').glob('*/index.html')
    for f in stale:
        if f.parent.name not in {e['slug'] for e in records}:
            f.unlink()
    (WORLD / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + '\n'.join(entries) + '\n</urlset>\n', encoding='utf-8')


if __name__ == '__main__':
    build()
