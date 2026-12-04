var MAX_VALUE_CHARS = 5000;
var MAX_TOTAL_CHARS = 20000;
var FIELDS = {
  attend:             { fields: ["name", "email", "city", "state", "participation", "tickets", "tickets_vigil", "tickets_march", "group_or_bus_captain"], required: ["name", "email", "city", "state"] },
  special_events:     { fields: ["name", "email", "city", "state", "special_event_tickets"], required: ["name", "email", "city", "state"] },
  for_artists:        { fields: ["name", "email", "phone", "city_and_state", "discipline", "solo_or_group", "work_links", "message"], required: ["name", "email", "city_and_state", "discipline"] },
  churches:           { fields: ["church_name", "representative_name", "representative_email", "representative_phone", "delegation_estimate"], required: ["church_name", "representative_name", "representative_email", "delegation_estimate"] },
  organizations:      { fields: ["organization_name", "representative_name", "representative_email", "representative_phone", "delegation_estimate", "participation"], required: ["organization_name", "representative_name", "representative_email", "delegation_estimate"] },
  states:             { fields: ["name", "email", "city", "state", "coordination_region", "experience"], required: ["name", "email", "city", "state", "coordination_region"] },
  transportation:     { fields: ["representative_name", "representative_email", "representative_phone", "departure_city", "departure_state", "vehicle_information", "estimated_passengers", "group_or_organization_name", "planned_arrival_day"], required: ["representative_name", "representative_email", "departure_city", "departure_state", "vehicle_information", "estimated_passengers"] },
  volunteer:          { fields: ["name", "email", "phone", "availability", "experience"], required: ["name", "email", "availability", "experience"] },
  marshals:           { fields: ["name", "email", "phone", "availability", "qualifications"], required: ["name", "email", "phone", "availability", "qualifications"] },
  sponsors:           { fields: ["organization_name", "representative_name", "representative_email", "inquiry"], required: ["organization_name", "representative_name", "representative_email", "inquiry"] },
  accessibility:      { fields: ["name", "email", "assistance_request"], required: ["name", "email", "assistance_request"] },
  contact:            { fields: ["name", "email", "topic", "message"], required: ["name", "email", "topic", "message"] },
  stories:            { fields: ["name", "email", "city", "state", "story", "publication_permission"], required: ["name", "email", "city", "state", "story"] },
  watch:              { fields: ["name", "email", "city", "state", "gathering_place", "expected_participants"], required: ["name", "email", "city", "state", "gathering_place"] },
  guide:              { fields: ["name", "email"], required: ["name", "email"] },
  toni_help:          { fields: ["name", "email", "message"], required: ["name", "email", "message"] },
  press_inquiry:      { fields: ["organization", "representative_name", "email", "inquiry_type", "inquiry"], required: ["organization", "representative_name", "email", "inquiry_type", "inquiry"] },
  media_accreditation:{ fields: ["organization", "representative_name", "representative_email", "accreditation_request"], required: ["organization", "representative_name", "representative_email", "accreditation_request"] },
  one_human_family:   { fields: ["host_name", "organization", "email", "phone", "gathering_name", "city", "state", "zip", "gathering_place", "place_address", "place_status", "expected_attendance", "place_capacity", "local_start_time", "local_end_time", "open_or_set_group", "accessibility_notes", "listing_permission", "venue_permission_responsibility", "confirmation_understanding", "notes"], required: ["host_name", "email", "city", "state", "gathering_place", "place_status", "expected_attendance", "open_or_set_group", "listing_permission", "venue_permission_responsibility", "confirmation_understanding"] },
  find_gathering:     { fields: ["name", "email", "city", "state", "zip"], required: ["name", "email", "city", "state", "zip"] }
};
