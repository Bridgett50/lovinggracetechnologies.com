(() => {
  const fields = [
    'host-name', 'org', 'email', 'phone', 'gathering-name', 'city', 'state', 'zip',
    'place', 'address', 'place-status', 'expected', 'capacity', 'start', 'end',
    'open', 'access', 'publish', 'notes',
  ];
  const translations = {
    es: {
      title: 'Organiza un encuentro', intro: 'Pueden presentar una solicitud personas de cualquier país.',
      worldwide: 'Busca un encuentro o elige un idioma.',
      instructions: 'Cuéntanos sobre el encuentro que quieres organizar. El equipo coordinador revisa cada solicitud y confirma los encuentros antes de publicarlos. Enviar el formulario no confirma tu encuentro.',
      heading: 'Solicitud para organizar un encuentro', sent: 'Gracias. Tu solicitud se ha enviado al equipo organizador.',
      labels: [
        'Nombre de la persona organizadora', 'Organización, iglesia o grupo (opcional)', 'Correo electrónico', 'Teléfono (opcional)',
        'Nombre del encuentro (opcional)', 'Ciudad', 'País y estado, provincia o región', 'Código postal (opcional)',
        'Lugar del encuentro, como una iglesia, un parque, un salón o una casa', 'Dirección o cruce más cercano (opcional)',
        'Estado de la reserva del lugar', 'Asistencia prevista (estimación)', 'Capacidad del lugar, si se conoce (opcional)',
        'Hora local de inicio (opcional)', 'Hora local de finalización (opcional)', '¿Abierto al público o para un grupo cerrado?',
        'Notas sobre accesibilidad (opcional)', '¿Podemos publicar el nombre del encuentro, ciudad, región, país, fecha y hora?', '¿Algo más que debamos saber? (opcional)',
      ],
      region: 'Indica tu país. Añade tu estado, provincia o región, si corresponde.',
      address: 'Tu dirección exacta se mantiene en privado. El directorio público puede mostrar la ciudad, región y país. La dirección de un lugar solo se puede publicar con un permiso aparte.',
      choose: 'Elige una opción', place: ['Confirmado', 'En trámite', 'Necesito orientación'],
      attendance: ['Menos de 25', '25 a 99', '100 a 499', '500 a 999', '1.000 o más'],
      audience: ['Abierto al público', 'Para un grupo cerrado'], publish: ['Sí, publica mi encuentro', 'No, mantén mi encuentro en privado'],
      legend: 'Confirma lo siguiente',
      responsibility: 'Entiendo que debo obtener permiso para usar el lugar y cumplir los requisitos locales aplicables.',
      confirmation: 'Entiendo que enviar este formulario no confirma mi encuentro ni lo publica automáticamente. Una persona del equipo coordinador debe revisarlo y confirmarlo primero.',
      submit: 'Enviar solicitud',
    },
    fr: {
      title: 'Organiser une rencontre', intro: 'Les personnes de tous les pays peuvent déposer une demande.',
      worldwide: 'Trouvez une rencontre ou choisissez une langue.',
      instructions: 'Parlez-nous de la rencontre que vous souhaitez organiser. L’équipe examine chaque demande et confirme les rencontres avant leur publication. L’envoi du formulaire ne confirme pas votre rencontre.',
      heading: 'Demande pour organiser une rencontre', sent: 'Merci. Votre demande a été envoyée à l’équipe organisatrice.',
      labels: [
        'Nom de la personne responsable', 'Organisation, église ou groupe (facultatif)', 'Adresse e-mail', 'Téléphone (facultatif)',
        'Nom de la rencontre (facultatif)', 'Ville', 'Pays et État, province ou région', 'Code postal (facultatif)',
        'Lieu, par exemple une église, un parc, une salle ou un domicile', 'Adresse ou carrefour le plus proche (facultatif)',
        'Disponibilité du lieu', 'Participation prévue (estimation)', 'Capacité du lieu, si connue (facultatif)',
        'Heure locale de début (facultatif)', 'Heure locale de fin (facultatif)', 'Ouvert au public ou réservé à un groupe ?',
        'Informations sur l’accessibilité (facultatif)', 'Pouvons-nous publier le nom de la rencontre, la ville, la région, le pays, la date et l’heure ?', 'Autre information utile (facultatif)',
      ],
      region: 'Indiquez votre pays et, le cas échéant, votre État, province ou région.',
      address: 'Votre adresse exacte reste confidentielle. Le répertoire public peut afficher la ville, la région et le pays. L’adresse d’un lieu ne peut être publiée qu’avec une autorisation distincte.',
      choose: 'Choisissez une option', place: ['Confirmé', 'En cours', 'Besoin de conseils'],
      attendance: ['Moins de 25', '25 à 99', '100 à 499', '500 à 999', '1 000 ou plus'],
      audience: ['Ouvert au public', 'Réservé à un groupe'], publish: ['Oui, publiez ma rencontre', 'Non, gardez ma rencontre privée'],
      legend: 'Veuillez confirmer',
      responsibility: 'Je comprends que je dois obtenir l’autorisation d’utiliser le lieu et respecter les exigences locales applicables.',
      confirmation: 'Je comprends que l’envoi de ce formulaire ne confirme pas ma rencontre et ne la publie pas automatiquement. L’équipe doit d’abord l’examiner et la confirmer.',
      submit: 'Envoyer la demande',
    },
    pt: {
      title: 'Organize um encontro', intro: 'Pessoas de qualquer país podem enviar uma solicitação.',
      worldwide: 'Encontre um encontro ou escolha um idioma.',
      instructions: 'Conte-nos sobre o encontro que você quer organizar. A equipe analisa cada solicitação e confirma os encontros antes da publicação. O envio do formulário não confirma o encontro.',
      heading: 'Solicitação para organizar um encontro', sent: 'Agradecemos. Sua solicitação foi enviada à equipe organizadora.',
      labels: [
        'Nome da pessoa responsável', 'Organização, igreja ou grupo (opcional)', 'E-mail', 'Telefone (opcional)',
        'Nome do encontro (opcional)', 'Cidade', 'País e estado, província ou região', 'Código postal (opcional)',
        'Local do encontro, como igreja, parque, salão ou residência', 'Endereço ou cruzamento mais próximo (opcional)',
        'Situação do local', 'Público esperado (estimativa)', 'Capacidade do local, se conhecida (opcional)',
        'Horário local de início (opcional)', 'Horário local de término (opcional)', 'Aberto ao público ou restrito a um grupo?',
        'Observações sobre acessibilidade (opcional)', 'Podemos publicar o nome do encontro, cidade, região, país, data e hora?', 'Algo mais que devemos saber? (opcional)',
      ],
      region: 'Informe seu país e, se for o caso, seu estado, província ou região.',
      address: 'Seu endereço exato permanece privado. O diretório público pode mostrar cidade, região e país. O endereço do local só pode ser publicado com autorização específica.',
      choose: 'Escolha uma opção', place: ['Confirmado', 'Em negociação', 'Preciso de orientação'],
      attendance: ['Menos de 25', '25 a 99', '100 a 499', '500 a 999', '1.000 ou mais'],
      audience: ['Aberto ao público', 'Restrito a um grupo'], publish: ['Sim, publique meu encontro', 'Não, mantenha meu encontro privado'],
      legend: 'Confirme o seguinte',
      responsibility: 'Entendo que devo obter autorização para usar o local e cumprir as exigências locais aplicáveis.',
      confirmation: 'Entendo que enviar este formulário não confirma nem publica automaticamente o encontro. A equipe precisa analisar e confirmar a solicitação primeiro.',
      submit: 'Enviar solicitação',
    },
  };
  const form = document.querySelector('form.march-form');
  const receipt = document.getElementById('form-sent');
  const memoryKey = 'gkhn-host-language';
  const requested = new URLSearchParams(window.location.search).get('lang');
  let lang = requested;

  try {
    if (!lang && !receipt.hidden) lang = sessionStorage.getItem(memoryKey);
    sessionStorage.removeItem(memoryKey);
  } catch { /* Form language selection remains available without storage. */ }

  if (!Object.hasOwn(translations, lang)) return;
  const copy = translations[lang];
  const set = (selector, value) => { document.querySelector(selector).textContent = value; };

  document.documentElement.lang = lang;
  document.title = copy.title + ' | God Knew Her Name March on Washington';
  document.querySelector('.masthead, .site-header, header')?.setAttribute('lang', 'en');
  document.querySelector('footer')?.setAttribute('lang', 'en');
  set('main h1', copy.title);
  set('#host-language-intro', copy.intro);
  set('#host-language-link', copy.worldwide);
  set('#host-language-instructions', copy.instructions);
  set('[href="#page-form"]', copy.heading);
  set('#page-form', copy.heading);
  set('#form-sent', copy.sent);
  fields.forEach((field, index) => set('label[for="ohf-' + field + '"]', copy.labels[index]));
  set('#ohf-state-help', copy.region);
  set('#host-address-disclosure', copy.address);
  set('form legend', copy.legend);
  set('form button[type="submit"]', copy.submit);
  for (const [name, text] of [
    ['venue_permission_responsibility', copy.responsibility],
    ['confirmation_understanding', copy.confirmation],
  ]) {
    const checkbox = form.elements.namedItem(name);
    checkbox.parentElement.replaceChildren(checkbox, document.createTextNode(' ' + text));
  }

  for (const [field, labels] of Object.entries({
    place_status: copy.place, expected_attendance: copy.attendance,
    open_or_set_group: copy.audience, listing_permission: copy.publish,
  })) {
    const select = form.elements.namedItem(field);
    [...select.options].forEach((option, index) => {
      // The existing Apps Script endpoint and CRM receive the established values.
      option.value = option.value;
      option.textContent = index === 0 ? copy.choose : labels[index - 1];
    });
  }
  form.addEventListener('submit', () => {
    try { sessionStorage.setItem(memoryKey, lang); } catch { /* Storage is optional. */ }
  });
})();
