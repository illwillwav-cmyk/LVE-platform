
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "assemblies": {
                  Row: {
                    "category": string,"created_at": string,"description": string,"device_type": Database["public"]['Enums']["device_type"] | null,"id": string,"is_active": boolean,"name": string,"tags": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"is_active"?: boolean,"name"?: string,"tags"?: (string)[]
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"is_active"?: boolean,"name"?: string,"tags"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"assembly_items": {
                  Row: {
                    "assembly_id": string,"created_at": string,"id": string,"item_id": string,"quantity": number,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assembly_id": string,"created_at"?: string,"id"?: string,"item_id": string,"quantity": number,"sort_order"?: number
                  }
                  Update: {
                    "assembly_id"?: string,"created_at"?: string,"id"?: string,"item_id"?: string,"quantity"?: number,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "assembly_items_assembly_id_fkey"
      columns: ["assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assembly_items_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    }
                  ]
                },"check_dismissals": {
                  Row: {
                    "created_at": string,"created_by": string,"estimate_id": string,"id": string,"part": string,"rule_id": string,"section_id": string | null,"shortfall": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"estimate_id": string,"id"?: string,"part"?: string,"rule_id": string,"section_id"?: string | null,"shortfall": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"estimate_id"?: string,"id"?: string,"part"?: string,"rule_id"?: string,"section_id"?: string | null,"shortfall"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_dismissals_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_dismissals_rule_id_fkey"
      columns: ["rule_id"]
isOneToOne: false
      referencedRelation: "check_rules"
      referencedColumns: ["id"]
    }
                  ]
                },"check_rule_changes": {
                  Row: {
                    "action": string,"changed_by": string,"changed_by_name": string,"created_at": string,"id": string,"new_row": Json | null,"old_row": Json | null,"rule_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"id"?: string,"new_row"?: Json | null,"old_row"?: Json | null,"rule_id": string
                  }
                  Update: {
                    "action"?: string,"changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"id"?: string,"new_row"?: Json | null,"old_row"?: Json | null,"rule_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_rule_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"check_rules": {
                  Row: {
                    "enabled": boolean,"id": string,"needs_qty": number | null,"needs_type": Database["public"]['Enums']["device_type"] | null,"params": NonNullable<Json>,"scope": Database["public"]['Enums']["check_scope"] | null,"severity": Database["public"]['Enums']["check_severity"],"starter_no": number | null,"when_type": Database["public"]['Enums']["device_type"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"id"?: string,"needs_qty"?: number | null,"needs_type"?: Database["public"]['Enums']["device_type"] | null,"params"?: NonNullable<Json>,"scope"?: Database["public"]['Enums']["check_scope"] | null,"severity"?: Database["public"]['Enums']["check_severity"],"starter_no"?: number | null,"when_type"?: Database["public"]['Enums']["device_type"] | null
                  }
                  Update: {
                    "enabled"?: boolean,"id"?: string,"needs_qty"?: number | null,"needs_type"?: Database["public"]['Enums']["device_type"] | null,"params"?: NonNullable<Json>,"scope"?: Database["public"]['Enums']["check_scope"] | null,"severity"?: Database["public"]['Enums']["check_severity"],"starter_no"?: number | null,"when_type"?: Database["public"]['Enums']["device_type"] | null
                  }
                  Relationships: [
                    
                  ]
                },"closeout_signoffs": {
                  Row: {
                    "author_id": string,"author_name": string,"created_at": string,"id": string,"job_id": string,"kind": Database["public"]['Enums']["closeout_check"],"not_needed": boolean,"note": string,"signature_path": string | null,"signer_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"author_name"?: string,"created_at"?: string,"id"?: string,"job_id": string,"kind": Database["public"]['Enums']["closeout_check"],"not_needed"?: boolean,"note"?: string,"signature_path"?: string | null,"signer_name"?: string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"created_at"?: string,"id"?: string,"job_id"?: string,"kind"?: Database["public"]['Enums']["closeout_check"],"not_needed"?: boolean,"note"?: string,"signature_path"?: string | null,"signer_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "closeout_signoffs_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "closeout_signoffs_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"company_settings": {
                  Row: {
                    "address": string,"cable_ft_per_camera": number,"cable_ft_per_drop": number,"cable_ft_per_reader": number,"cable_ft_per_wap": number,"company_name": string,"created_at": string,"default_cable_waste_bp": number,"default_exclusions": string,"default_inclusions": string,"default_labour_class_id": string | null,"default_labour_markup_bp": number,"default_material_markup_bp": number,"default_material_waste_bp": number,"default_overhead_bp": number,"default_tax_bp": number,"default_tax_labour": boolean,"default_terms": string,"email": string,"id": boolean,"margin_floor_bp": number,"phone": string,"price_check_days": number,"proposal_email_message": string,"service_loop_ft": number,"vault_allow_password": boolean,"vault_reveal_scope": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string,"cable_ft_per_camera"?: number,"cable_ft_per_drop"?: number,"cable_ft_per_reader"?: number,"cable_ft_per_wap"?: number,"company_name"?: string,"created_at"?: string,"default_cable_waste_bp"?: number,"default_exclusions"?: string,"default_inclusions"?: string,"default_labour_class_id"?: string | null,"default_labour_markup_bp"?: number,"default_material_markup_bp"?: number,"default_material_waste_bp"?: number,"default_overhead_bp"?: number,"default_tax_bp"?: number,"default_tax_labour"?: boolean,"default_terms"?: string,"email"?: string,"id"?: boolean,"margin_floor_bp"?: number,"phone"?: string,"price_check_days"?: number,"proposal_email_message"?: string,"service_loop_ft"?: number,"vault_allow_password"?: boolean,"vault_reveal_scope"?: string
                  }
                  Update: {
                    "address"?: string,"cable_ft_per_camera"?: number,"cable_ft_per_drop"?: number,"cable_ft_per_reader"?: number,"cable_ft_per_wap"?: number,"company_name"?: string,"created_at"?: string,"default_cable_waste_bp"?: number,"default_exclusions"?: string,"default_inclusions"?: string,"default_labour_class_id"?: string | null,"default_labour_markup_bp"?: number,"default_material_markup_bp"?: number,"default_material_waste_bp"?: number,"default_overhead_bp"?: number,"default_tax_bp"?: number,"default_tax_labour"?: boolean,"default_terms"?: string,"email"?: string,"id"?: boolean,"margin_floor_bp"?: number,"phone"?: string,"price_check_days"?: number,"proposal_email_message"?: string,"service_loop_ft"?: number,"vault_allow_password"?: boolean,"vault_reveal_scope"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_settings_default_labour_class_id_fkey"
      columns: ["default_labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    }
                  ]
                },"credential_events": {
                  Row: {
                    "about_user_id": string | null,"action": string,"at": string,"credential_id": string | null,"device_name": string,"id": number,"ip": string,"method": string | null,"passkey_id": string | null,"property_id": string | null,"user_agent": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "about_user_id"?: string | null,"action": string,"at"?: string,"credential_id"?: string | null,"device_name"?: string,"id"?: never,"ip"?: string,"method"?: string | null,"passkey_id"?: string | null,"property_id"?: string | null,"user_agent"?: string,"user_id": string
                  }
                  Update: {
                    "about_user_id"?: string | null,"action"?: string,"at"?: string,"credential_id"?: string | null,"device_name"?: string,"id"?: never,"ip"?: string,"method"?: string | null,"passkey_id"?: string | null,"property_id"?: string | null,"user_agent"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credential_events_about_user_id_fkey"
      columns: ["about_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credential_events_credential_id_fkey"
      columns: ["credential_id"]
isOneToOne: false
      referencedRelation: "site_credentials"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credential_events_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credential_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_item_costs": {
                  Row: {
                    "created_at": string,"customer_id": string,"expires_on": string | null,"item_id": string,"note": string,"supplier_id": string | null,"unit_cost_cents": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"customer_id": string,"expires_on"?: string | null,"item_id": string,"note"?: string,"supplier_id"?: string | null,"unit_cost_cents": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"customer_id"?: string,"expires_on"?: string | null,"item_id"?: string,"note"?: string,"supplier_id"?: string | null,"unit_cost_cents"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_item_costs_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_item_costs_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_item_costs_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_requests": {
                  Row: {
                    "contact_email": string,"contact_name": string,"contact_phone": string,"created_at": string,"created_by": string | null,"customer_id": string | null,"estimate_id": string | null,"estimator_id": string | null,"id": string,"notes": string,"property_id": string | null,"request_number": number,"site_address": string,"source": string,"status": string,"updated_at": string,"walk_id": string | null,"what_for": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_email"?: string,"contact_name"?: string,"contact_phone"?: string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"estimate_id"?: string | null,"estimator_id"?: string | null,"id"?: string,"notes"?: string,"property_id"?: string | null,"request_number"?: never,"site_address"?: string,"source"?: string,"status"?: string,"updated_at"?: string,"walk_id"?: string | null,"what_for"?: string
                  }
                  Update: {
                    "contact_email"?: string,"contact_name"?: string,"contact_phone"?: string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"estimate_id"?: string | null,"estimator_id"?: string | null,"id"?: string,"notes"?: string,"property_id"?: string | null,"request_number"?: never,"site_address"?: string,"source"?: string,"status"?: string,"updated_at"?: string,"walk_id"?: string | null,"what_for"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_requests_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_requests_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_requests_estimator_id_fkey"
      columns: ["estimator_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_requests_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_requests_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "billing_city": string,"billing_country": string,"billing_postal_code": string,"billing_province": string,"billing_street1": string,"billing_street2": string,"company_name": string,"created_at": string,"custom_fields": NonNullable<Json>,"email": string,"emails": NonNullable<Json>,"first_name": string,"id": string,"is_archived": boolean,"is_company": boolean,"is_lead": boolean,"jobber_id": string,"jobber_updated_at": string | null,"jobber_url": string,"last_name": string,"lead_source": string,"name": string,"phone": string,"phones": NonNullable<Json>,"rfi_code": string | null,"tags": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_city"?: string,"billing_country"?: string,"billing_postal_code"?: string,"billing_province"?: string,"billing_street1"?: string,"billing_street2"?: string,"company_name"?: string,"created_at"?: string,"custom_fields"?: NonNullable<Json>,"email"?: string,"emails"?: NonNullable<Json>,"first_name"?: string,"id"?: string,"is_archived"?: boolean,"is_company"?: boolean,"is_lead"?: boolean,"jobber_id"?: string,"jobber_updated_at"?: string | null,"jobber_url"?: string,"last_name"?: string,"lead_source"?: string,"name"?: string,"phone"?: string,"phones"?: NonNullable<Json>,"rfi_code"?: string | null,"tags"?: (string)[]
                  }
                  Update: {
                    "billing_city"?: string,"billing_country"?: string,"billing_postal_code"?: string,"billing_province"?: string,"billing_street1"?: string,"billing_street2"?: string,"company_name"?: string,"created_at"?: string,"custom_fields"?: NonNullable<Json>,"email"?: string,"emails"?: NonNullable<Json>,"first_name"?: string,"id"?: string,"is_archived"?: boolean,"is_company"?: boolean,"is_lead"?: boolean,"jobber_id"?: string,"jobber_updated_at"?: string | null,"jobber_url"?: string,"last_name"?: string,"lead_source"?: string,"name"?: string,"phone"?: string,"phones"?: NonNullable<Json>,"rfi_code"?: string | null,"tags"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"daily_reports": {
                  Row: {
                    "author_id": string,"author_name": string,"created_at": string,"hours": number,"id": string,"job_id": string,"report_date": string,"team_note": string,"work_done": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"created_at"?: string,"hours": number,"id"?: string,"job_id": string,"report_date": string,"team_note"?: string,"work_done": string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"created_at"?: string,"hours"?: number,"id"?: string,"job_id"?: string,"report_date"?: string,"team_note"?: string,"work_done"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_reports_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "daily_reports_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"device_events": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"created_at": string,"device_id": string,"happened_on": string,"id": string,"job_id": string | null,"kind": Database["public"]['Enums']["device_event_kind"]
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"device_id": string,"happened_on"?: string,"id"?: string,"job_id"?: string | null,"kind": Database["public"]['Enums']["device_event_kind"]
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"device_id"?: string,"happened_on"?: string,"id"?: string,"job_id"?: string | null,"kind"?: Database["public"]['Enums']["device_event_kind"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_events_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_events_device_id_fkey"
      columns: ["device_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_events_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"device_slots": {
                  Row: {
                    "created_at": string,"device_type": Database["public"]['Enums']["device_type"],"id": string,"job_id": string,"job_material_id": string | null,"label": string,"location": string,"sort_order": number,"takeoff_mark_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"device_type": Database["public"]['Enums']["device_type"],"id"?: string,"job_id": string,"job_material_id"?: string | null,"label"?: string,"location"?: string,"sort_order"?: number,"takeoff_mark_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"device_type"?: Database["public"]['Enums']["device_type"],"id"?: string,"job_id"?: string,"job_material_id"?: string | null,"label"?: string,"location"?: string,"sort_order"?: number,"takeoff_mark_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_slots_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_slots_job_material_id_job_id_fkey"
      columns: ["job_material_id","job_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "device_slots_takeoff_mark_id_fkey"
      columns: ["takeoff_mark_id"]
isOneToOne: false
      referencedRelation: "takeoff_marks"
      referencedColumns: ["id"]
    }
                  ]
                },"devices": {
                  Row: {
                    "cable_id": string,"closet": string,"config_notes": string,"controller_id": string | null,"created_at": string,"device_type": Database["public"]['Enums']["device_type"] | null,"door": string,"firmware": string,"gateway": unknown,"hostname": string,"id": string,"installed_by": string,"installed_on": string,"ip": unknown,"item_id": string | null,"job_id": string | null,"job_material_id": string | null,"label": string,"lens": string,"location": string,"login_ref": string,"mac": unknown,"manufacturer": string,"model": string,"mount_height": string,"notes": string,"nvr_channel": number | null,"nvr_id": string | null,"panel_port": string,"patch_panel": string,"poe": boolean | null,"property_id": string,"reader_port": string,"replaces_id": string | null,"serial": string,"slot_id": string | null,"status": Database["public"]['Enums']["device_status"],"switch_id": string | null,"switch_port": string,"vlan": number | null,"warranty_ends": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cable_id"?: string,"closet"?: string,"config_notes"?: string,"controller_id"?: string | null,"created_at"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"door"?: string,"firmware"?: string,"gateway"?: unknown,"hostname"?: string,"id"?: string,"installed_by"?: string,"installed_on"?: string,"ip"?: unknown,"item_id"?: string | null,"job_id"?: string | null,"job_material_id"?: string | null,"label"?: string,"lens"?: string,"location": string,"login_ref"?: string,"mac"?: unknown,"manufacturer"?: string,"model"?: string,"mount_height"?: string,"notes"?: string,"nvr_channel"?: number | null,"nvr_id"?: string | null,"panel_port"?: string,"patch_panel"?: string,"poe"?: boolean | null,"property_id": string,"reader_port"?: string,"replaces_id"?: string | null,"serial"?: string,"slot_id"?: string | null,"status"?: Database["public"]['Enums']["device_status"],"switch_id"?: string | null,"switch_port"?: string,"vlan"?: number | null,"warranty_ends"?: string | null
                  }
                  Update: {
                    "cable_id"?: string,"closet"?: string,"config_notes"?: string,"controller_id"?: string | null,"created_at"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"door"?: string,"firmware"?: string,"gateway"?: unknown,"hostname"?: string,"id"?: string,"installed_by"?: string,"installed_on"?: string,"ip"?: unknown,"item_id"?: string | null,"job_id"?: string | null,"job_material_id"?: string | null,"label"?: string,"lens"?: string,"location"?: string,"login_ref"?: string,"mac"?: unknown,"manufacturer"?: string,"model"?: string,"mount_height"?: string,"notes"?: string,"nvr_channel"?: number | null,"nvr_id"?: string | null,"panel_port"?: string,"patch_panel"?: string,"poe"?: boolean | null,"property_id"?: string,"reader_port"?: string,"replaces_id"?: string | null,"serial"?: string,"slot_id"?: string | null,"status"?: Database["public"]['Enums']["device_status"],"switch_id"?: string | null,"switch_port"?: string,"vlan"?: number | null,"warranty_ends"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devices_controller_id_property_id_fkey"
      columns: ["controller_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "devices_installed_by_fkey"
      columns: ["installed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_job_material_id_job_id_fkey"
      columns: ["job_material_id","job_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "devices_nvr_id_property_id_fkey"
      columns: ["nvr_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "devices_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_replaces_id_fkey"
      columns: ["replaces_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_slot_id_job_id_fkey"
      columns: ["slot_id","job_id"]
isOneToOne: false
      referencedRelation: "device_slots"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "devices_switch_id_property_id_fkey"
      columns: ["switch_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    }
                  ]
                },"estimate_follow_ups": {
                  Row: {
                    "estimate_id": string,"follow_up_on": string | null,"lost_reason": string,"note": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "estimate_id": string,"follow_up_on"?: string | null,"lost_reason"?: string,"note"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "estimate_id"?: string,"follow_up_on"?: string | null,"lost_reason"?: string,"note"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_follow_ups_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: true
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_follow_ups_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_labour_rates": {
                  Row: {
                    "cost_rate_cents": number,"labour_class_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_rate_cents": number,"labour_class_id": string,"version_id": string
                  }
                  Update: {
                    "cost_rate_cents"?: number,"labour_class_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_labour_rates_labour_class_id_fkey"
      columns: ["labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_labour_rates_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_line_components": {
                  Row: {
                    "cable_kind": Database["public"]['Enums']["cable_kind"] | null,"created_at": string,"description": string,"device_type": Database["public"]['Enums']["device_type"] | null,"id": string,"item_id": string | null,"labour_class_id": string | null,"labour_hours_per_unit": number,"line_id": string,"quantity_per": number,"sort_order": number,"unit": string,"unit_cost_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"item_id"?: string | null,"labour_class_id"?: string | null,"labour_hours_per_unit": number,"line_id": string,"quantity_per": number,"sort_order"?: number,"unit"?: string,"unit_cost_cents": number
                  }
                  Update: {
                    "cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"item_id"?: string | null,"labour_class_id"?: string | null,"labour_hours_per_unit"?: number,"line_id"?: string,"quantity_per"?: number,"sort_order"?: number,"unit"?: string,"unit_cost_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_line_components_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_line_components_labour_class_id_fkey"
      columns: ["labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_line_components_line_id_fkey"
      columns: ["line_id"]
isOneToOne: false
      referencedRelation: "estimate_lines"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_lines": {
                  Row: {
                    "assembly_id": string | null,"cable_kind": Database["public"]['Enums']["cable_kind"] | null,"created_at": string,"description": string,"device_style": Database["public"]['Enums']["device_style"] | null,"device_type": Database["public"]['Enums']["device_type"] | null,"drop_per_run": number | null,"id": string,"item_id": string | null,"labour_class_id": string | null,"labour_difficulty": number | null,"labour_hours_per_unit": number,"labour_markup_bp": number | null,"labour_rate_cents": number | null,"material_markup_bp": number | null,"measure": Database["public"]['Enums']["item_measure"],"quantity": number,"run_count": number | null,"section_id": string,"sort_order": number,"takeoff_item_id": string | null,"takeoff_style": number | null,"unit": string,"unit_cost_cents": number,"version_id": string,"waste_bp": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assembly_id"?: string | null,"cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"drop_per_run"?: number | null,"id"?: string,"item_id"?: string | null,"labour_class_id"?: string | null,"labour_difficulty"?: number | null,"labour_hours_per_unit"?: number,"labour_markup_bp"?: number | null,"labour_rate_cents"?: number | null,"material_markup_bp"?: number | null,"measure"?: Database["public"]['Enums']["item_measure"],"quantity"?: number,"run_count"?: number | null,"section_id": string,"sort_order": number,"takeoff_item_id"?: string | null,"takeoff_style"?: number | null,"unit"?: string,"unit_cost_cents"?: number,"version_id": string,"waste_bp"?: number | null
                  }
                  Update: {
                    "assembly_id"?: string | null,"cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"drop_per_run"?: number | null,"id"?: string,"item_id"?: string | null,"labour_class_id"?: string | null,"labour_difficulty"?: number | null,"labour_hours_per_unit"?: number,"labour_markup_bp"?: number | null,"labour_rate_cents"?: number | null,"material_markup_bp"?: number | null,"measure"?: Database["public"]['Enums']["item_measure"],"quantity"?: number,"run_count"?: number | null,"section_id"?: string,"sort_order"?: number,"takeoff_item_id"?: string | null,"takeoff_style"?: number | null,"unit"?: string,"unit_cost_cents"?: number,"version_id"?: string,"waste_bp"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_lines_assembly_id_fkey"
      columns: ["assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_labour_class_id_fkey"
      columns: ["labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_section_id_version_id_fkey"
      columns: ["section_id","version_id"]
isOneToOne: false
      referencedRelation: "estimate_sections"
      referencedColumns: ["id","version_id"]
    },{
      foreignKeyName: "estimate_lines_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_sections": {
                  Row: {
                    "created_at": string,"door_hardware_by_others": boolean,"id": string,"is_alternate": boolean,"kind": Database["public"]['Enums']["section_kind"] | null,"name": string,"sort_order": number,"uses_existing_cabling": boolean,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"door_hardware_by_others"?: boolean,"id"?: string,"is_alternate"?: boolean,"kind"?: Database["public"]['Enums']["section_kind"] | null,"name"?: string,"sort_order": number,"uses_existing_cabling"?: boolean,"version_id": string
                  }
                  Update: {
                    "created_at"?: string,"door_hardware_by_others"?: boolean,"id"?: string,"is_alternate"?: boolean,"kind"?: Database["public"]['Enums']["section_kind"] | null,"name"?: string,"sort_order"?: number,"uses_existing_cabling"?: boolean,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_sections_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_versions": {
                  Row: {
                    "cable_waste_bp": number,"created_at": string,"default_labour_class_id": string | null,"estimate_id": string,"id": string,"labour_difficulty": number,"labour_markup_bp": number,"locked_at": string | null,"material_markup_bp": number,"material_waste_bp": number,"overhead_bp": number,"tax_bp": number,"tax_labour": boolean,"version_no": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cable_waste_bp": number,"created_at"?: string,"default_labour_class_id"?: string | null,"estimate_id": string,"id"?: string,"labour_difficulty"?: number,"labour_markup_bp": number,"locked_at"?: string | null,"material_markup_bp": number,"material_waste_bp"?: number,"overhead_bp": number,"tax_bp": number,"tax_labour": boolean,"version_no": number
                  }
                  Update: {
                    "cable_waste_bp"?: number,"created_at"?: string,"default_labour_class_id"?: string | null,"estimate_id"?: string,"id"?: string,"labour_difficulty"?: number,"labour_markup_bp"?: number,"locked_at"?: string | null,"material_markup_bp"?: number,"material_waste_bp"?: number,"overhead_bp"?: number,"tax_bp"?: number,"tax_labour"?: boolean,"version_no"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_versions_default_labour_class_id_fkey"
      columns: ["default_labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_versions_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    }
                  ]
                },"estimates": {
                  Row: {
                    "accepted_alternate_ids": (string)[],"accepted_at": string | null,"bid_due_date": string | null,"change_order_job_id": string | null,"change_order_no": number | null,"co_approval_method": string | null,"co_approval_note": string,"co_approved_at": string | null,"co_approved_by": string | null,"co_recorded_by": string | null,"copied_from": string | null,"created_at": string,"current_version_id": string | null,"customer_id": string | null,"estimate_number": number | null,"estimator_id": string,"id": string,"is_project": boolean,"is_template": boolean,"jobber_pushed_at": string | null,"jobber_quote_id": string | null,"jobber_quote_number": string | null,"jobber_quote_url": string | null,"parent_estimate_id": string | null,"phase_no": number | null,"property_id": string | null,"reminders_on": boolean,"status": Database["public"]['Enums']["estimate_status"],"title": string,"value_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_alternate_ids"?: (string)[],"accepted_at"?: string | null,"bid_due_date"?: string | null,"change_order_job_id"?: string | null,"change_order_no"?: number | null,"co_approval_method"?: string | null,"co_approval_note"?: string,"co_approved_at"?: string | null,"co_approved_by"?: string | null,"co_recorded_by"?: string | null,"copied_from"?: string | null,"created_at"?: string,"current_version_id"?: string | null,"customer_id"?: string | null,"estimate_number"?: number | null,"estimator_id"?: string,"id"?: string,"is_project"?: boolean,"is_template"?: boolean,"jobber_pushed_at"?: string | null,"jobber_quote_id"?: string | null,"jobber_quote_number"?: string | null,"jobber_quote_url"?: string | null,"parent_estimate_id"?: string | null,"phase_no"?: number | null,"property_id"?: string | null,"reminders_on"?: boolean,"status"?: Database["public"]['Enums']["estimate_status"],"title"?: string,"value_cents"?: number
                  }
                  Update: {
                    "accepted_alternate_ids"?: (string)[],"accepted_at"?: string | null,"bid_due_date"?: string | null,"change_order_job_id"?: string | null,"change_order_no"?: number | null,"co_approval_method"?: string | null,"co_approval_note"?: string,"co_approved_at"?: string | null,"co_approved_by"?: string | null,"co_recorded_by"?: string | null,"copied_from"?: string | null,"created_at"?: string,"current_version_id"?: string | null,"customer_id"?: string | null,"estimate_number"?: number | null,"estimator_id"?: string,"id"?: string,"is_project"?: boolean,"is_template"?: boolean,"jobber_pushed_at"?: string | null,"jobber_quote_id"?: string | null,"jobber_quote_number"?: string | null,"jobber_quote_url"?: string | null,"parent_estimate_id"?: string | null,"phase_no"?: number | null,"property_id"?: string | null,"reminders_on"?: boolean,"status"?: Database["public"]['Enums']["estimate_status"],"title"?: string,"value_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimates_change_order_job_fkey"
      columns: ["change_order_job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_co_recorded_by_fkey"
      columns: ["co_recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_copied_from_fkey"
      columns: ["copied_from"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_current_version_id_id_fkey"
      columns: ["current_version_id","id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id","estimate_id"]
    },{
      foreignKeyName: "estimates_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_estimator_id_fkey"
      columns: ["estimator_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_parent_estimate_id_fkey"
      columns: ["parent_estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"field_rules": {
                  Row: {
                    "checkin_flag_ft": number | null,"id": boolean,"new_jobs_gc_daily_logs": boolean,"overtime_after_hours": number,"updated_at": string,"workday_ends": string,"workday_starts": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checkin_flag_ft"?: number | null,"id"?: boolean,"new_jobs_gc_daily_logs"?: boolean,"overtime_after_hours"?: number,"updated_at"?: string,"workday_ends"?: string,"workday_starts"?: string
                  }
                  Update: {
                    "checkin_flag_ft"?: number | null,"id"?: boolean,"new_jobs_gc_daily_logs"?: boolean,"overtime_after_hours"?: number,"updated_at"?: string,"workday_ends"?: string,"workday_starts"?: string
                  }
                  Relationships: [
                    
                  ]
                },"guide_comments": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"created_at": string,"edited_at": string | null,"guide_id": string,"hidden_at": string | null,"hidden_by_name": string,"id": string,"parent_id": string | null,"promoted_at": string | null,"promoted_by_name": string,"step_key": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"body": string,"created_at"?: string,"edited_at"?: string | null,"guide_id": string,"hidden_at"?: string | null,"hidden_by_name"?: string,"id"?: string,"parent_id"?: string | null,"promoted_at"?: string | null,"promoted_by_name"?: string,"step_key"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"edited_at"?: string | null,"guide_id"?: string,"hidden_at"?: string | null,"hidden_by_name"?: string,"id"?: string,"parent_id"?: string | null,"promoted_at"?: string | null,"promoted_by_name"?: string,"step_key"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_comments_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_comments_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_comments_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "guide_comments"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_feedback": {
                  Row: {
                    "created_at": string,"guide_id": string,"helpful": boolean,"revision_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"guide_id": string,"helpful": boolean,"revision_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"guide_id"?: string,"helpful"?: boolean,"revision_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_feedback_revision_id_guide_id_fkey"
      columns: ["revision_id","guide_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id","guide_id"]
    },{
      foreignKeyName: "guide_feedback_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_files": {
                  Row: {
                    "caption": string,"comment_id": string | null,"created_at": string,"file_name": string,"guide_id": string,"id": string,"kind": Database["public"]['Enums']["guide_file_kind"],"mime_type": string | null,"review_id": string | null,"revision_id": string | null,"size_bytes": number,"step_id": string | null,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string,"comment_id"?: string | null,"created_at"?: string,"file_name": string,"guide_id": string,"id"?: string,"kind": Database["public"]['Enums']["guide_file_kind"],"mime_type"?: string | null,"review_id"?: string | null,"revision_id"?: string | null,"size_bytes"?: number,"step_id"?: string | null,"storage_path": string,"uploaded_by"?: string
                  }
                  Update: {
                    "caption"?: string,"comment_id"?: string | null,"created_at"?: string,"file_name"?: string,"guide_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["guide_file_kind"],"mime_type"?: string | null,"review_id"?: string | null,"revision_id"?: string | null,"size_bytes"?: number,"step_id"?: string | null,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_files_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "guide_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_files_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_files_review_id_fkey"
      columns: ["review_id"]
isOneToOne: false
      referencedRelation: "guide_reviews"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_files_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_files_step_id_revision_id_fkey"
      columns: ["step_id","revision_id"]
isOneToOne: false
      referencedRelation: "guide_steps"
      referencedColumns: ["id","revision_id"]
    },{
      foreignKeyName: "guide_files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_links": {
                  Row: {
                    "assembly_id": string | null,"created_at": string,"created_by": string | null,"guide_id": string,"id": string,"item_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assembly_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"guide_id": string,"id"?: string,"item_id"?: string | null
                  }
                  Update: {
                    "assembly_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"guide_id"?: string,"id"?: string,"item_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_links_assembly_id_fkey"
      columns: ["assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_links_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_links_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_queue": {
                  Row: {
                    "added_by": string | null,"added_by_name": string,"created_at": string,"daily_report_id": string | null,"decided_at": string | null,"guide_comment_id": string | null,"guide_id": string | null,"id": string,"job_file_id": string | null,"job_note_id": string | null,"roadblock_id": string | null,"source": Database["public"]['Enums']["field_source"],"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"added_by_name"?: string,"created_at"?: string,"daily_report_id"?: string | null,"decided_at"?: string | null,"guide_comment_id"?: string | null,"guide_id"?: string | null,"id"?: string,"job_file_id"?: string | null,"job_note_id"?: string | null,"roadblock_id"?: string | null,"source": Database["public"]['Enums']["field_source"],"status"?: string
                  }
                  Update: {
                    "added_by"?: string | null,"added_by_name"?: string,"created_at"?: string,"daily_report_id"?: string | null,"decided_at"?: string | null,"guide_comment_id"?: string | null,"guide_id"?: string | null,"id"?: string,"job_file_id"?: string | null,"job_note_id"?: string | null,"roadblock_id"?: string | null,"source"?: Database["public"]['Enums']["field_source"],"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_queue_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_daily_report_id_fkey"
      columns: ["daily_report_id"]
isOneToOne: true
      referencedRelation: "daily_reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_guide_comment_id_fkey"
      columns: ["guide_comment_id"]
isOneToOne: true
      referencedRelation: "guide_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_job_file_id_fkey"
      columns: ["job_file_id"]
isOneToOne: true
      referencedRelation: "job_files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_job_note_id_fkey"
      columns: ["job_note_id"]
isOneToOne: true
      referencedRelation: "job_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_queue_roadblock_id_fkey"
      columns: ["roadblock_id"]
isOneToOne: true
      referencedRelation: "roadblocks"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_reads": {
                  Row: {
                    "guide_id": string,"read_at": string,"revision_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "guide_id": string,"read_at"?: string,"revision_id": string,"user_id"?: string
                  }
                  Update: {
                    "guide_id"?: string,"read_at"?: string,"revision_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_reads_revision_id_guide_id_fkey"
      columns: ["revision_id","guide_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id","guide_id"]
    },{
      foreignKeyName: "guide_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_reviews": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"closed_at": string | null,"closed_by_name": string,"created_at": string,"guide_id": string,"id": string,"reason": Database["public"]['Enums']["guide_review_reason"],"reply": string,"status": Database["public"]['Enums']["guide_review_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"body"?: string,"closed_at"?: string | null,"closed_by_name"?: string,"created_at"?: string,"guide_id": string,"id"?: string,"reason": Database["public"]['Enums']["guide_review_reason"],"reply"?: string,"status"?: Database["public"]['Enums']["guide_review_status"]
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"closed_at"?: string | null,"closed_by_name"?: string,"created_at"?: string,"guide_id"?: string,"id"?: string,"reason"?: Database["public"]['Enums']["guide_review_reason"],"reply"?: string,"status"?: Database["public"]['Enums']["guide_review_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_reviews_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_reviews_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_revisions": {
                  Row: {
                    "author_id": string,"author_name": string,"base_revision_id": string | null,"category": Database["public"]['Enums']["guide_category"],"created_at": string,"decided_at": string | null,"decided_by_name": string,"decision_note": string,"done_looks_like": string,"folder": string | null,"guide_id": string,"id": string,"published_at": string | null,"status": Database["public"]['Enums']["guide_revision_status"],"submitted_at": string | null,"summary": string,"tags": (string)[],"title": string,"tools": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"base_revision_id"?: string | null,"category"?: Database["public"]['Enums']["guide_category"],"created_at"?: string,"decided_at"?: string | null,"decided_by_name"?: string,"decision_note"?: string,"done_looks_like"?: string,"folder"?: string | null,"guide_id": string,"id"?: string,"published_at"?: string | null,"status"?: Database["public"]['Enums']["guide_revision_status"],"submitted_at"?: string | null,"summary"?: string,"tags"?: (string)[],"title"?: string,"tools"?: string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"base_revision_id"?: string | null,"category"?: Database["public"]['Enums']["guide_category"],"created_at"?: string,"decided_at"?: string | null,"decided_by_name"?: string,"decision_note"?: string,"done_looks_like"?: string,"folder"?: string | null,"guide_id"?: string,"id"?: string,"published_at"?: string | null,"status"?: Database["public"]['Enums']["guide_revision_status"],"submitted_at"?: string | null,"summary"?: string,"tags"?: (string)[],"title"?: string,"tools"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_revisions_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_revisions_base_revision_id_fkey"
      columns: ["base_revision_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_revisions_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_step_photos": {
                  Row: {
                    "added_by": string,"added_by_name": string,"created_at": string,"decided_at": string | null,"decided_by_name": string,"file_id": string | null,"file_name": string,"guide_id": string,"id": string,"mime_type": string | null,"size_bytes": number,"status": string,"step_key": string,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string,"added_by_name"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by_name"?: string,"file_id"?: string | null,"file_name": string,"guide_id": string,"id"?: string,"mime_type"?: string | null,"size_bytes"?: number,"status"?: string,"step_key": string,"storage_path": string
                  }
                  Update: {
                    "added_by"?: string,"added_by_name"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by_name"?: string,"file_id"?: string | null,"file_name"?: string,"guide_id"?: string,"id"?: string,"mime_type"?: string | null,"size_bytes"?: number,"status"?: string,"step_key"?: string,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_step_photos_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_step_photos_file_id_fkey"
      columns: ["file_id"]
isOneToOne: false
      referencedRelation: "guide_files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guide_step_photos_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    }
                  ]
                },"guide_steps": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"revision_id": string,"sort_order": number,"step_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"created_at"?: string,"id"?: string,"revision_id": string,"sort_order"?: number,"step_key"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"revision_id"?: string,"sort_order"?: number,"step_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guide_steps_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"guides": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"published_revision_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"published_revision_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"published_revision_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "guides_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "guides_published_revision_id_id_fkey"
      columns: ["published_revision_id","id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id","guide_id"]
    }
                  ]
                },"home_layouts": {
                  Row: {
                    "updated_at": string,"user_id": string,"widgets": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "updated_at"?: string,"user_id"?: string,"widgets": (string)[]
                  }
                  Update: {
                    "updated_at"?: string,"user_id"?: string,"widgets"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "home_layouts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"house_standard_changes": {
                  Row: {
                    "changed_by": string,"changed_by_name": string,"created_at": string,"field": string,"id": string,"new_value": number | null,"office_only": boolean,"old_value": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"field": string,"id"?: string,"new_value"?: number | null,"office_only": boolean,"old_value"?: number | null
                  }
                  Update: {
                    "changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"field"?: string,"id"?: string,"new_value"?: number | null,"office_only"?: boolean,"old_value"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "house_standard_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_locations": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"job_id": string | null,"location_type": string,"name": string,"notes": string,"profile_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"job_id"?: string | null,"location_type": string,"name": string,"notes"?: string,"profile_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"job_id"?: string | null,"location_type"?: string,"name"?: string,"notes"?: string,"profile_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_locations_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_locations_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_stock": {
                  Row: {
                    "bin_location": string,"id": string,"item_id": string,"location_id": string,"min_quantity": number,"quantity": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bin_location"?: string,"id"?: string,"item_id": string,"location_id": string,"min_quantity"?: number,"quantity"?: number,"updated_at"?: string
                  }
                  Update: {
                    "bin_location"?: string,"id"?: string,"item_id"?: string,"location_id"?: string,"min_quantity"?: number,"quantity"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_stock_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_stock_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "inventory_locations"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_transactions": {
                  Row: {
                    "created_at": string,"from_location_id": string | null,"id": string,"item_id": string,"job_id": string | null,"note": string,"performed_by": string | null,"performed_by_name": string,"quantity": number,"request_id": string | null,"to_location_id": string | null,"transaction_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"from_location_id"?: string | null,"id"?: string,"item_id": string,"job_id"?: string | null,"note"?: string,"performed_by"?: string | null,"performed_by_name"?: string,"quantity": number,"request_id"?: string | null,"to_location_id"?: string | null,"transaction_type": string
                  }
                  Update: {
                    "created_at"?: string,"from_location_id"?: string | null,"id"?: string,"item_id"?: string,"job_id"?: string | null,"note"?: string,"performed_by"?: string | null,"performed_by_name"?: string,"quantity"?: number,"request_id"?: string | null,"to_location_id"?: string | null,"transaction_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_transactions_from_location_id_fkey"
      columns: ["from_location_id"]
isOneToOne: false
      referencedRelation: "inventory_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_transactions_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_transactions_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_transactions_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_transactions_to_location_id_fkey"
      columns: ["to_location_id"]
isOneToOne: false
      referencedRelation: "inventory_locations"
      referencedColumns: ["id"]
    }
                  ]
                },"item_vendor_prices": {
                  Row: {
                    "item_id": string,"price_requested_at": string | null,"supplier_id": string,"unit_cost_cents": number,"updated_at": string,"vendor_part_number": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "item_id": string,"price_requested_at"?: string | null,"supplier_id": string,"unit_cost_cents": number,"updated_at"?: string,"vendor_part_number"?: string | null
                  }
                  Update: {
                    "item_id"?: string,"price_requested_at"?: string | null,"supplier_id"?: string,"unit_cost_cents"?: number,"updated_at"?: string,"vendor_part_number"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_vendor_prices_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "item_vendor_prices_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"items": {
                  Row: {
                    "amps": number | null,"cable_kind": Database["public"]['Enums']["cable_kind"] | null,"category": string,"channels": number | null,"cost_updated_at": string,"created_at": string,"description": string,"device_style": Database["public"]['Enums']["device_style"] | null,"device_type": Database["public"]['Enums']["device_type"] | null,"device_type_confirmed": boolean,"doors": number | null,"hardware_kit": boolean,"hfov_deg": number | null,"id": string,"includes_storage": boolean | null,"is_active": boolean,"jobber_id": string | null,"labour_class_id": string | null,"labour_hours_per_unit": number,"manufacturer": string,"measure": Database["public"]['Enums']["item_measure"],"msrp_cents": number | null,"name": string,"outputs": number | null,"package_feet": number | null,"part_number": string,"poe_draw_w": number | null,"poe_watts": number | null,"ports": number | null,"price_check_days": number | null,"self_powered": boolean | null,"supplier_id": string | null,"unit": string,"unit_cost_cents": number,"warranty_months": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amps"?: number | null,"cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"category"?: string,"channels"?: number | null,"cost_updated_at"?: string,"created_at"?: string,"description"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"device_type_confirmed"?: boolean,"doors"?: number | null,"hardware_kit"?: boolean,"hfov_deg"?: number | null,"id"?: string,"includes_storage"?: boolean | null,"is_active"?: boolean,"jobber_id"?: string | null,"labour_class_id"?: string | null,"labour_hours_per_unit"?: number,"manufacturer"?: string,"measure"?: Database["public"]['Enums']["item_measure"],"msrp_cents"?: number | null,"name"?: string,"outputs"?: number | null,"package_feet"?: number | null,"part_number"?: string,"poe_draw_w"?: number | null,"poe_watts"?: number | null,"ports"?: number | null,"price_check_days"?: number | null,"self_powered"?: boolean | null,"supplier_id"?: string | null,"unit"?: string,"unit_cost_cents"?: number,"warranty_months"?: number | null
                  }
                  Update: {
                    "amps"?: number | null,"cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"category"?: string,"channels"?: number | null,"cost_updated_at"?: string,"created_at"?: string,"description"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"device_type_confirmed"?: boolean,"doors"?: number | null,"hardware_kit"?: boolean,"hfov_deg"?: number | null,"id"?: string,"includes_storage"?: boolean | null,"is_active"?: boolean,"jobber_id"?: string | null,"labour_class_id"?: string | null,"labour_hours_per_unit"?: number,"manufacturer"?: string,"measure"?: Database["public"]['Enums']["item_measure"],"msrp_cents"?: number | null,"name"?: string,"outputs"?: number | null,"package_feet"?: number | null,"part_number"?: string,"poe_draw_w"?: number | null,"poe_watts"?: number | null,"ports"?: number | null,"price_check_days"?: number | null,"self_powered"?: boolean | null,"supplier_id"?: string | null,"unit"?: string,"unit_cost_cents"?: number,"warranty_months"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "items_labour_class_id_fkey"
      columns: ["labour_class_id"]
isOneToOne: false
      referencedRelation: "labour_classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "items_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"job_baseline": {
                  Row: {
                    "change_order_id": string | null,"created_at": string,"id": string,"is_alternate": boolean,"job_id": string,"labour_cost_cents": number,"labour_hours": number,"labour_material_cost_cents": number,"labour_material_sell_cents": number,"labour_sell_cents": number,"material_cost_cents": number,"material_sell_cents": number,"overhead_cents": number,"section_id": string,"section_name": string,"sell_cents": number,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "change_order_id"?: string | null,"created_at"?: string,"id"?: string,"is_alternate": boolean,"job_id": string,"labour_cost_cents": number,"labour_hours": number,"labour_material_cost_cents"?: number,"labour_material_sell_cents"?: number,"labour_sell_cents": number,"material_cost_cents": number,"material_sell_cents": number,"overhead_cents": number,"section_id": string,"section_name"?: string,"sell_cents": number,"sort_order": number
                  }
                  Update: {
                    "change_order_id"?: string | null,"created_at"?: string,"id"?: string,"is_alternate"?: boolean,"job_id"?: string,"labour_cost_cents"?: number,"labour_hours"?: number,"labour_material_cost_cents"?: number,"labour_material_sell_cents"?: number,"labour_sell_cents"?: number,"material_cost_cents"?: number,"material_sell_cents"?: number,"overhead_cents"?: number,"section_id"?: string,"section_name"?: string,"sell_cents"?: number,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_baseline_change_order_id_fkey"
      columns: ["change_order_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_baseline_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_baseline_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "estimate_sections"
      referencedColumns: ["id"]
    }
                  ]
                },"job_billed": {
                  Row: {
                    "as_of": string,"billed_cents": number,"job_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "as_of": string,"billed_cents": number,"job_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "as_of"?: string,"billed_cents"?: number,"job_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_billed_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_billed_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_files": {
                  Row: {
                    "as_built": boolean,"created_at": string,"daily_report_id": string | null,"file_name": string,"id": string,"job_id": string,"job_note_id": string | null,"kind": Database["public"]['Enums']["job_file_kind"],"material_request_id": string | null,"mime_type": string | null,"plan_pin_id": string | null,"roadblock_id": string | null,"size_bytes": number,"storage_path": string,"task_id": string | null,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "as_built"?: boolean,"created_at"?: string,"daily_report_id"?: string | null,"file_name": string,"id"?: string,"job_id": string,"job_note_id"?: string | null,"kind": Database["public"]['Enums']["job_file_kind"],"material_request_id"?: string | null,"mime_type"?: string | null,"plan_pin_id"?: string | null,"roadblock_id"?: string | null,"size_bytes"?: number,"storage_path": string,"task_id"?: string | null,"uploaded_by"?: string
                  }
                  Update: {
                    "as_built"?: boolean,"created_at"?: string,"daily_report_id"?: string | null,"file_name"?: string,"id"?: string,"job_id"?: string,"job_note_id"?: string | null,"kind"?: Database["public"]['Enums']["job_file_kind"],"material_request_id"?: string | null,"mime_type"?: string | null,"plan_pin_id"?: string | null,"roadblock_id"?: string | null,"size_bytes"?: number,"storage_path"?: string,"task_id"?: string | null,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_files_daily_report_id_fkey"
      columns: ["daily_report_id"]
isOneToOne: false
      referencedRelation: "daily_reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_job_note_id_fkey"
      columns: ["job_note_id"]
isOneToOne: false
      referencedRelation: "job_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_material_request_id_fkey"
      columns: ["material_request_id"]
isOneToOne: false
      referencedRelation: "material_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_plan_pin_id_fkey"
      columns: ["plan_pin_id"]
isOneToOne: false
      referencedRelation: "plan_pins"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_roadblock_id_fkey"
      columns: ["roadblock_id"]
isOneToOne: false
      referencedRelation: "roadblocks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_files_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "job_files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_materials": {
                  Row: {
                    "cable_kind": Database["public"]['Enums']["cable_kind"] | null,"created_at": string,"description": string,"device_type": Database["public"]['Enums']["device_type"] | null,"id": string,"item_id": string | null,"job_id": string,"manufacturer": string,"ordered_at": string | null,"ordered_by": string | null,"ordered_by_name": string,"ordered_note": string,"part_number": string,"quantity": number,"sort_order": number,"task_id": string | null,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"item_id"?: string | null,"job_id": string,"manufacturer"?: string,"ordered_at"?: string | null,"ordered_by"?: string | null,"ordered_by_name"?: string,"ordered_note"?: string,"part_number"?: string,"quantity": number,"sort_order"?: number,"task_id"?: string | null,"unit"?: string
                  }
                  Update: {
                    "cable_kind"?: Database["public"]['Enums']["cable_kind"] | null,"created_at"?: string,"description"?: string,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"item_id"?: string | null,"job_id"?: string,"manufacturer"?: string,"ordered_at"?: string | null,"ordered_by"?: string | null,"ordered_by_name"?: string,"ordered_note"?: string,"part_number"?: string,"quantity"?: number,"sort_order"?: number,"task_id"?: string | null,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_materials_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_materials_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_materials_ordered_by_fkey"
      columns: ["ordered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_materials_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"job_milestones": {
                  Row: {
                    "created_at": string,"due_date": string | null,"id": string,"job_id": string,"reached_on": string | null,"sort_order": number,"target_end": string | null,"target_start": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"due_date"?: string | null,"id"?: string,"job_id": string,"reached_on"?: string | null,"sort_order"?: number,"target_end"?: string | null,"target_start"?: string | null,"title": string
                  }
                  Update: {
                    "created_at"?: string,"due_date"?: string | null,"id"?: string,"job_id"?: string,"reached_on"?: string | null,"sort_order"?: number,"target_end"?: string | null,"target_start"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_milestones_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"job_notes": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"created_at": string,"id": string,"job_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"body": string,"created_at"?: string,"id"?: string,"job_id": string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"id"?: string,"job_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_notes_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"job_plan_uploads": {
                  Row: {
                    "created_at": string,"file_name": string,"id": string,"job_id": string,"page_count": number,"size_bytes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"file_name"?: string,"id"?: string,"job_id": string,"page_count": number,"size_bytes": number
                  }
                  Update: {
                    "created_at"?: string,"file_name"?: string,"id"?: string,"job_id"?: string,"page_count"?: number,"size_bytes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_plan_uploads_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"job_purchase_order_item_costs": {
                  Row: {
                    "po_item_id": string,"unit_cost_cents": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "po_item_id": string,"unit_cost_cents"?: number,"updated_at"?: string
                  }
                  Update: {
                    "po_item_id"?: string,"unit_cost_cents"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_purchase_order_item_costs_po_item_id_fkey"
      columns: ["po_item_id"]
isOneToOne: true
      referencedRelation: "job_purchase_order_items"
      referencedColumns: ["id"]
    }
                  ]
                },"job_purchase_order_items": {
                  Row: {
                    "created_at": string,"description": string,"id": string,"item_id": string | null,"job_id": string,"manufacturer": string,"part_number": string,"po_id": string,"quantity_ordered": number,"quantity_received": number,"quantity_stocked": number,"sort_order": number,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string,"id"?: string,"item_id"?: string | null,"job_id": string,"manufacturer"?: string,"part_number"?: string,"po_id": string,"quantity_ordered"?: number,"quantity_received"?: number,"quantity_stocked"?: number,"sort_order"?: number,"unit"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"id"?: string,"item_id"?: string | null,"job_id"?: string,"manufacturer"?: string,"part_number"?: string,"po_id"?: string,"quantity_ordered"?: number,"quantity_received"?: number,"quantity_stocked"?: number,"sort_order"?: number,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_purchase_order_items_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_order_items_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_order_items_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "job_purchase_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"job_purchase_orders": {
                  Row: {
                    "carrier": string,"created_at": string,"expected_date": string | null,"fulfillment_method": string,"id": string,"job_id": string,"notes": string,"picked_up_at": string | null,"picked_up_by": string | null,"pickup_location": string,"pickup_ready_at": string | null,"pickup_ref": string,"po_number": string,"receive_location_id": string | null,"sent_by_name": string,"sent_how": string | null,"sent_on": string | null,"staging_location": string,"status": string,"supplier_id": string | null,"tracking_number": string,"updated_at": string,"vendor_name": string,"verified_on_site_at": string | null,"verified_on_site_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "carrier"?: string,"created_at"?: string,"expected_date"?: string | null,"fulfillment_method"?: string,"id"?: string,"job_id": string,"notes"?: string,"picked_up_at"?: string | null,"picked_up_by"?: string | null,"pickup_location"?: string,"pickup_ready_at"?: string | null,"pickup_ref"?: string,"po_number"?: string,"receive_location_id"?: string | null,"sent_by_name"?: string,"sent_how"?: string | null,"sent_on"?: string | null,"staging_location"?: string,"status"?: string,"supplier_id"?: string | null,"tracking_number"?: string,"updated_at"?: string,"vendor_name"?: string,"verified_on_site_at"?: string | null,"verified_on_site_by"?: string | null
                  }
                  Update: {
                    "carrier"?: string,"created_at"?: string,"expected_date"?: string | null,"fulfillment_method"?: string,"id"?: string,"job_id"?: string,"notes"?: string,"picked_up_at"?: string | null,"picked_up_by"?: string | null,"pickup_location"?: string,"pickup_ready_at"?: string | null,"pickup_ref"?: string,"po_number"?: string,"receive_location_id"?: string | null,"sent_by_name"?: string,"sent_how"?: string | null,"sent_on"?: string | null,"staging_location"?: string,"status"?: string,"supplier_id"?: string | null,"tracking_number"?: string,"updated_at"?: string,"vendor_name"?: string,"verified_on_site_at"?: string | null,"verified_on_site_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_purchase_orders_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_orders_picked_up_by_fkey"
      columns: ["picked_up_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_orders_receive_location_id_fkey"
      columns: ["receive_location_id"]
isOneToOne: false
      referencedRelation: "inventory_locations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_orders_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_purchase_orders_verified_on_site_by_fkey"
      columns: ["verified_on_site_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_schedule_assignees": {
                  Row: {
                    "created_at": string,"job_id": string,"schedule_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"job_id": string,"schedule_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"job_id"?: string,"schedule_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_schedule_assignees_schedule_id_job_id_fkey"
      columns: ["schedule_id","job_id"]
isOneToOne: false
      referencedRelation: "job_schedules"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "job_schedule_assignees_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"job_schedule_tasks": {
                  Row: {
                    "created_at": string,"job_id": string,"schedule_id": string,"task_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"job_id": string,"schedule_id": string,"task_id": string
                  }
                  Update: {
                    "created_at"?: string,"job_id"?: string,"schedule_id"?: string,"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_schedule_tasks_schedule_id_job_id_fkey"
      columns: ["schedule_id","job_id"]
isOneToOne: false
      referencedRelation: "job_schedules"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "job_schedule_tasks_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"job_schedules": {
                  Row: {
                    "all_day": boolean,"created_at": string,"created_by": string | null,"ends_at": string,"id": string,"job_id": string,"notes": string,"starts_at": string,"status": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at": string,"id"?: string,"job_id": string,"notes"?: string,"starts_at": string,"status"?: string,"title"?: string
                  }
                  Update: {
                    "all_day"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"id"?: string,"job_id"?: string,"notes"?: string,"starts_at"?: string,"status"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_schedules_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_schedules_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"job_sheets": {
                  Row: {
                    "archived": boolean,"created_at": string,"id": string,"images": NonNullable<Json>,"job_id": string,"page_box": (number)[],"page_no": number,"page_rotate": number,"rotation": number,"sheet_number": string,"sort_order": number,"supersedes": string | null,"takeoff_sheet_id": string | null,"title": string,"upload_id": string | null,"user_unit": number,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"images": NonNullable<Json>,"job_id": string,"page_box": (number)[],"page_no": number,"page_rotate": number,"rotation"?: number,"sheet_number"?: string,"sort_order"?: number,"supersedes"?: string | null,"takeoff_sheet_id"?: string | null,"title"?: string,"upload_id"?: string | null,"user_unit"?: number,"version"?: number
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"id"?: string,"images"?: NonNullable<Json>,"job_id"?: string,"page_box"?: (number)[],"page_no"?: number,"page_rotate"?: number,"rotation"?: number,"sheet_number"?: string,"sort_order"?: number,"supersedes"?: string | null,"takeoff_sheet_id"?: string | null,"title"?: string,"upload_id"?: string | null,"user_unit"?: number,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_sheets_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_sheets_supersedes_fkey"
      columns: ["supersedes"]
isOneToOne: false
      referencedRelation: "job_sheets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_sheets_takeoff_sheet_id_fkey"
      columns: ["takeoff_sheet_id"]
isOneToOne: false
      referencedRelation: "takeoff_sheets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_sheets_upload_id_job_id_fkey"
      columns: ["upload_id","job_id"]
isOneToOne: false
      referencedRelation: "job_plan_uploads"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"job_walk_assignees": {
                  Row: {
                    "assigned_by": string | null,"created_at": string,"id": string,"user_id": string,"walk_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_by"?: string | null,"created_at"?: string,"id"?: string,"user_id": string,"walk_id": string
                  }
                  Update: {
                    "assigned_by"?: string | null,"created_at"?: string,"id"?: string,"user_id"?: string,"walk_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walk_assignees_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_assignees_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_assignees_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    }
                  ]
                },"job_walk_items": {
                  Row: {
                    "cable_run_ft": number | null,"category": string,"created_at": string,"description": string,"est_hours": number,"id": string,"item_id": string | null,"location_label": string,"manufacturer": string,"mount_notes": string,"notes": string,"part_number": string,"quantity": number,"sort_order": number,"unit": string,"walk_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cable_run_ft"?: number | null,"category"?: string,"created_at"?: string,"description"?: string,"est_hours"?: number,"id"?: string,"item_id"?: string | null,"location_label"?: string,"manufacturer"?: string,"mount_notes"?: string,"notes"?: string,"part_number"?: string,"quantity"?: number,"sort_order"?: number,"unit"?: string,"walk_id": string
                  }
                  Update: {
                    "cable_run_ft"?: number | null,"category"?: string,"created_at"?: string,"description"?: string,"est_hours"?: number,"id"?: string,"item_id"?: string | null,"location_label"?: string,"manufacturer"?: string,"mount_notes"?: string,"notes"?: string,"part_number"?: string,"quantity"?: number,"sort_order"?: number,"unit"?: string,"walk_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walk_items_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_items_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    }
                  ]
                },"job_walk_photos": {
                  Row: {
                    "caption": string,"created_at": string,"file_name": string,"id": string,"location_label": string,"markup": Json | null,"original_path": string | null,"print_mark_id": string | null,"storage_path": string,"taken_by": string | null,"walk_id": string,"walk_item_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"location_label"?: string,"markup"?: Json | null,"original_path"?: string | null,"print_mark_id"?: string | null,"storage_path": string,"taken_by"?: string | null,"walk_id": string,"walk_item_id"?: string | null
                  }
                  Update: {
                    "caption"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"location_label"?: string,"markup"?: Json | null,"original_path"?: string | null,"print_mark_id"?: string | null,"storage_path"?: string,"taken_by"?: string | null,"walk_id"?: string,"walk_item_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walk_photos_print_mark_fkey"
      columns: ["print_mark_id","walk_id"]
isOneToOne: false
      referencedRelation: "job_walk_print_marks"
      referencedColumns: ["id","walk_id"]
    },{
      foreignKeyName: "job_walk_photos_taken_by_fkey"
      columns: ["taken_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_photos_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_photos_walk_item_id_fkey"
      columns: ["walk_item_id"]
isOneToOne: false
      referencedRelation: "job_walk_items"
      referencedColumns: ["id"]
    }
                  ]
                },"job_walk_print_marks": {
                  Row: {
                    "color": string,"created_at": string,"created_by": string | null,"device_style": Database["public"]['Enums']["device_style"] | null,"device_type": Database["public"]['Enums']["device_type"] | null,"fov_angle": number | null,"fov_dir": number | null,"fov_range": number | null,"id": string,"item_id": string | null,"kind": string,"label": string,"lens_mm": number | null,"mount_height_ft": number | null,"note": string,"points": NonNullable<Json>,"print_id": string,"updated_at": string,"walk_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"created_at"?: string,"created_by"?: string | null,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"fov_angle"?: number | null,"fov_dir"?: number | null,"fov_range"?: number | null,"id"?: string,"item_id"?: string | null,"kind": string,"label"?: string,"lens_mm"?: number | null,"mount_height_ft"?: number | null,"note"?: string,"points": NonNullable<Json>,"print_id": string,"updated_at"?: string,"walk_id": string
                  }
                  Update: {
                    "color"?: string,"created_at"?: string,"created_by"?: string | null,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"fov_angle"?: number | null,"fov_dir"?: number | null,"fov_range"?: number | null,"id"?: string,"item_id"?: string | null,"kind"?: string,"label"?: string,"lens_mm"?: number | null,"mount_height_ft"?: number | null,"note"?: string,"points"?: NonNullable<Json>,"print_id"?: string,"updated_at"?: string,"walk_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walk_print_marks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_print_marks_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_print_marks_print_id_walk_id_fkey"
      columns: ["print_id","walk_id"]
isOneToOne: false
      referencedRelation: "job_walk_prints"
      referencedColumns: ["id","walk_id"]
    }
                  ]
                },"job_walk_prints": {
                  Row: {
                    "created_at": string,"created_by": string | null,"file_name": string,"ft_per_pt": number | null,"id": string,"images": NonNullable<Json>,"name": string,"page_box": (number)[],"page_count": number,"page_no": number,"page_rotate": number,"size_bytes": number,"sort_order": number,"user_unit": number,"walk_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"file_name"?: string,"ft_per_pt"?: number | null,"id"?: string,"images": NonNullable<Json>,"name"?: string,"page_box": (number)[],"page_count": number,"page_no": number,"page_rotate": number,"size_bytes": number,"sort_order"?: number,"user_unit"?: number,"walk_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"file_name"?: string,"ft_per_pt"?: number | null,"id"?: string,"images"?: NonNullable<Json>,"name"?: string,"page_box"?: (number)[],"page_count"?: number,"page_no"?: number,"page_rotate"?: number,"size_bytes"?: number,"sort_order"?: number,"user_unit"?: number,"walk_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walk_prints_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walk_prints_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    }
                  ]
                },"job_walks": {
                  Row: {
                    "converted_estimate_id": string | null,"created_at": string,"created_by": string | null,"customer_id": string | null,"customer_name": string,"id": string,"lat": number | null,"lng": number | null,"property_id": string | null,"scope_notes": string,"site_address": string,"site_conditions": string,"site_contact": string,"status": string,"title": string,"updated_at": string,"visit_assignee_id": string | null,"visit_ends_at": string | null,"visit_starts_at": string | null,"walk_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "converted_estimate_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"customer_name"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"property_id"?: string | null,"scope_notes"?: string,"site_address"?: string,"site_conditions"?: string,"site_contact"?: string,"status"?: string,"title"?: string,"updated_at"?: string,"visit_assignee_id"?: string | null,"visit_ends_at"?: string | null,"visit_starts_at"?: string | null,"walk_date"?: string
                  }
                  Update: {
                    "converted_estimate_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"customer_name"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"property_id"?: string | null,"scope_notes"?: string,"site_address"?: string,"site_conditions"?: string,"site_contact"?: string,"status"?: string,"title"?: string,"updated_at"?: string,"visit_assignee_id"?: string | null,"visit_ends_at"?: string | null,"visit_starts_at"?: string | null,"walk_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_walks_converted_estimate_id_fkey"
      columns: ["converted_estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walks_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walks_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_walks_visit_assignee_id_fkey"
      columns: ["visit_assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"jobber_connection": {
                  Row: {
                    "access_expires_at": string | null,"access_token": string | null,"account_id": string | null,"account_name": string | null,"created_at": string,"customers_synced_at": string | null,"details_cursor": number | null,"details_synced_at": string | null,"id": boolean,"items_imported_at": string | null,"jobs_cursor": string | null,"jobs_synced_at": string | null,"last_sync_error": string | null,"needs_reauth": boolean,"refresh_started_at": string | null,"refresh_token": string | null,"sync_started_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_expires_at"?: string | null,"access_token"?: string | null,"account_id"?: string | null,"account_name"?: string | null,"created_at"?: string,"customers_synced_at"?: string | null,"details_cursor"?: number | null,"details_synced_at"?: string | null,"id"?: boolean,"items_imported_at"?: string | null,"jobs_cursor"?: string | null,"jobs_synced_at"?: string | null,"last_sync_error"?: string | null,"needs_reauth"?: boolean,"refresh_started_at"?: string | null,"refresh_token"?: string | null,"sync_started_at"?: string | null
                  }
                  Update: {
                    "access_expires_at"?: string | null,"access_token"?: string | null,"account_id"?: string | null,"account_name"?: string | null,"created_at"?: string,"customers_synced_at"?: string | null,"details_cursor"?: number | null,"details_synced_at"?: string | null,"id"?: boolean,"items_imported_at"?: string | null,"jobs_cursor"?: string | null,"jobs_synced_at"?: string | null,"last_sync_error"?: string | null,"needs_reauth"?: boolean,"refresh_started_at"?: string | null,"refresh_token"?: string | null,"sync_started_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"jobber_expenses": {
                  Row: {
                    "description": string,"entered_by": string,"expense_date": string | null,"id": string,"jobber_id": string,"jobber_job_id": string,"title": string,"total_cents": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string,"entered_by"?: string,"expense_date"?: string | null,"id"?: string,"jobber_id": string,"jobber_job_id": string,"title"?: string,"total_cents"?: number | null
                  }
                  Update: {
                    "description"?: string,"entered_by"?: string,"expense_date"?: string | null,"id"?: string,"jobber_id"?: string,"jobber_job_id"?: string,"title"?: string,"total_cents"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_expenses_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: false
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    }
                  ]
                },"jobber_jobs": {
                  Row: {
                    "completed_at": string | null,"customer_id": string,"details_partial": (string)[],"end_at": string | null,"id": string,"instructions": string,"job_number": number,"jobber_id": string,"jobber_updated_at": string | null,"jobber_url": string,"property_id": string | null,"start_at": string | null,"status": string,"title": string,"total_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"customer_id": string,"details_partial"?: (string)[],"end_at"?: string | null,"id"?: string,"instructions"?: string,"job_number": number,"jobber_id": string,"jobber_updated_at"?: string | null,"jobber_url"?: string,"property_id"?: string | null,"start_at"?: string | null,"status"?: string,"title"?: string,"total_cents"?: number
                  }
                  Update: {
                    "completed_at"?: string | null,"customer_id"?: string,"details_partial"?: (string)[],"end_at"?: string | null,"id"?: string,"instructions"?: string,"job_number"?: number,"jobber_id"?: string,"jobber_updated_at"?: string | null,"jobber_url"?: string,"property_id"?: string | null,"start_at"?: string | null,"status"?: string,"title"?: string,"total_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_jobs_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobber_jobs_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"jobber_line_items": {
                  Row: {
                    "description": string,"id": string,"jobber_id": string,"jobber_job_id": string,"name": string,"quantity": number,"sort_order": number,"taxable": boolean,"total_cents": number | null,"unit_price_cents": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string,"id"?: string,"jobber_id": string,"jobber_job_id": string,"name"?: string,"quantity"?: number,"sort_order"?: number,"taxable"?: boolean,"total_cents"?: number | null,"unit_price_cents"?: number | null
                  }
                  Update: {
                    "description"?: string,"id"?: string,"jobber_id"?: string,"jobber_job_id"?: string,"name"?: string,"quantity"?: number,"sort_order"?: number,"taxable"?: boolean,"total_cents"?: number | null,"unit_price_cents"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_line_items_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: false
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    }
                  ]
                },"jobber_notes": {
                  Row: {
                    "author_name": string,"body": string,"created_at": string,"customer_id": string,"id": string,"job_number": number | null,"jobber_id": string,"jobber_job_id": string | null,"jobber_url": string,"kind": string,"property_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_name"?: string,"body"?: string,"created_at": string,"customer_id": string,"id"?: string,"job_number"?: number | null,"jobber_id": string,"jobber_job_id"?: string | null,"jobber_url"?: string,"kind": string,"property_id"?: string | null
                  }
                  Update: {
                    "author_name"?: string,"body"?: string,"created_at"?: string,"customer_id"?: string,"id"?: string,"job_number"?: number | null,"jobber_id"?: string,"jobber_job_id"?: string | null,"jobber_url"?: string,"kind"?: string,"property_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_notes_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobber_notes_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: false
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    },{
      foreignKeyName: "jobber_notes_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"jobber_time_entries": {
                  Row: {
                    "duration_minutes": number | null,"end_at": string | null,"id": string,"jobber_id": string,"jobber_job_id": string,"note": string,"start_at": string | null,"user_name": string,"visit_jobber_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "duration_minutes"?: number | null,"end_at"?: string | null,"id"?: string,"jobber_id": string,"jobber_job_id": string,"note"?: string,"start_at"?: string | null,"user_name"?: string,"visit_jobber_id"?: string | null
                  }
                  Update: {
                    "duration_minutes"?: number | null,"end_at"?: string | null,"id"?: string,"jobber_id"?: string,"jobber_job_id"?: string,"note"?: string,"start_at"?: string | null,"user_name"?: string,"visit_jobber_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_time_entries_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: false
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    }
                  ]
                },"jobber_visits": {
                  Row: {
                    "assigned_names": (string)[],"completed_at": string | null,"end_at": string | null,"id": string,"jobber_id": string,"jobber_job_id": string,"start_at": string | null,"status": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_names"?: (string)[],"completed_at"?: string | null,"end_at"?: string | null,"id"?: string,"jobber_id": string,"jobber_job_id": string,"start_at"?: string | null,"status"?: string,"title"?: string
                  }
                  Update: {
                    "assigned_names"?: (string)[],"completed_at"?: string | null,"end_at"?: string | null,"id"?: string,"jobber_id"?: string,"jobber_job_id"?: string,"start_at"?: string | null,"status"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobber_visits_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: false
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "baseline_version_id": string | null,"completed_at": string | null,"completed_by": string | null,"created_at": string,"customer_id": string,"customer_name": string,"details": string,"device_id": string | null,"estimate_id": string | null,"gc_daily_logs": boolean,"id": string,"job_number": number,"jobber_job_id": string | null,"kind": Database["public"]['Enums']["job_kind"],"phase_no": number | null,"pm_id": string | null,"project_estimate_id": string | null,"project_key": string | null,"property_id": string | null,"scope_of_work": string,"service_billing": string | null,"setup_hidden": (string)[],"site_address": string,"site_contact": string,"status": Database["public"]['Enums']["job_status"],"title": string,"warranty_months": number,"warranty_of_job_id": string | null,"warranty_start": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "baseline_version_id"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"customer_id": string,"customer_name"?: string,"details"?: string,"device_id"?: string | null,"estimate_id"?: string | null,"gc_daily_logs"?: boolean,"id"?: string,"job_number": number,"jobber_job_id"?: string | null,"kind"?: Database["public"]['Enums']["job_kind"],"phase_no"?: number | null,"pm_id"?: string | null,"project_estimate_id"?: string | null,"project_key"?: never,"property_id"?: string | null,"scope_of_work"?: string,"service_billing"?: string | null,"setup_hidden"?: (string)[],"site_address"?: string,"site_contact"?: string,"status"?: Database["public"]['Enums']["job_status"],"title"?: string,"warranty_months"?: number,"warranty_of_job_id"?: string | null,"warranty_start"?: string | null
                  }
                  Update: {
                    "baseline_version_id"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"customer_id"?: string,"customer_name"?: string,"details"?: string,"device_id"?: string | null,"estimate_id"?: string | null,"gc_daily_logs"?: boolean,"id"?: string,"job_number"?: number,"jobber_job_id"?: string | null,"kind"?: Database["public"]['Enums']["job_kind"],"phase_no"?: number | null,"pm_id"?: string | null,"project_estimate_id"?: string | null,"project_key"?: never,"property_id"?: string | null,"scope_of_work"?: string,"service_billing"?: string | null,"setup_hidden"?: (string)[],"site_address"?: string,"site_contact"?: string,"status"?: Database["public"]['Enums']["job_status"],"title"?: string,"warranty_months"?: number,"warranty_of_job_id"?: string | null,"warranty_start"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobs_baseline_version_id_estimate_id_fkey"
      columns: ["baseline_version_id","estimate_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id","estimate_id"]
    },{
      foreignKeyName: "jobs_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_device_site"
      columns: ["device_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "jobs_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_jobber_job_id_fkey"
      columns: ["jobber_job_id"]
isOneToOne: true
      referencedRelation: "jobber_jobs"
      referencedColumns: ["jobber_id"]
    },{
      foreignKeyName: "jobs_pm_id_fkey"
      columns: ["pm_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_project_estimate_id_fkey"
      columns: ["project_estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_warranty_of_job_id_fkey"
      columns: ["warranty_of_job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"labour_classes": {
                  Row: {
                    "cost_rate_cents": number,"created_at": string,"id": string,"is_active": boolean,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_rate_cents": number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"sort_order"?: number
                  }
                  Update: {
                    "cost_rate_cents"?: number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"material_requests": {
                  Row: {
                    "author_id": string,"author_name": string,"created_at": string,"description": string,"id": string,"job_id": string,"job_material_id": string | null,"needed_by": string | null,"note": string,"quantity": number,"status": Database["public"]['Enums']["material_request_status"],"status_changed_at": string | null,"status_changed_by_name": string,"status_note": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"created_at"?: string,"description": string,"id"?: string,"job_id": string,"job_material_id"?: string | null,"needed_by"?: string | null,"note"?: string,"quantity": number,"status"?: Database["public"]['Enums']["material_request_status"],"status_changed_at"?: string | null,"status_changed_by_name"?: string,"status_note"?: string,"unit"?: string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"created_at"?: string,"description"?: string,"id"?: string,"job_id"?: string,"job_material_id"?: string | null,"needed_by"?: string | null,"note"?: string,"quantity"?: number,"status"?: Database["public"]['Enums']["material_request_status"],"status_changed_at"?: string | null,"status_changed_by_name"?: string,"status_note"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "material_requests_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "material_requests_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "material_requests_job_material_id_job_id_fkey"
      columns: ["job_material_id","job_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"meeting_action_items": {
                  Row: {
                    "client": string | null,"done_at": string | null,"done_by": string | null,"due": string | null,"due_text": string | null,"id": string,"position": number,"priority": string | null,"report_id": string,"site": string | null,"status": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client"?: string | null,"done_at"?: string | null,"done_by"?: string | null,"due"?: string | null,"due_text"?: string | null,"id": string,"position"?: number,"priority"?: string | null,"report_id": string,"site"?: string | null,"status"?: string,"title": string
                  }
                  Update: {
                    "client"?: string | null,"done_at"?: string | null,"done_by"?: string | null,"due"?: string | null,"due_text"?: string | null,"id"?: string,"position"?: number,"priority"?: string | null,"report_id"?: string,"site"?: string | null,"status"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "meeting_action_items_done_by_fkey"
      columns: ["done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meeting_action_items_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "meeting_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"meeting_action_owners": {
                  Row: {
                    "email": string | null,"item_id": string,"name": string,"org": string | null,"position": number,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "email"?: string | null,"item_id": string,"name"?: string,"org"?: string | null,"position": number,"user_id"?: string | null
                  }
                  Update: {
                    "email"?: string | null,"item_id"?: string,"name"?: string,"org"?: string | null,"position"?: number,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "meeting_action_owners_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "meeting_action_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "meeting_action_owners_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"meeting_reports": {
                  Row: {
                    "file_base": string,"generated_at": string | null,"id": string,"pdf_path": string | null,"report": string,"report_date": string | null,"report_type": string,"uploaded_at": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "file_base": string,"generated_at"?: string | null,"id"?: string,"pdf_path"?: string | null,"report"?: string,"report_date"?: string | null,"report_type"?: string,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "file_base"?: string,"generated_at"?: string | null,"id"?: string,"pdf_path"?: string | null,"report"?: string,"report_date"?: string | null,"report_type"?: string,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "meeting_reports_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_reads": {
                  Row: {
                    "notification_id": string,"read_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "notification_id": string,"read_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "notification_id"?: string,"read_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_reads_notification_id_fkey"
      columns: ["notification_id"]
isOneToOne: false
      referencedRelation: "notifications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "action_item_id": string | null,"actor_id": string | null,"actor_name": string,"created_at": string,"detail": string,"guide_id": string | null,"guide_review_id": string | null,"guide_revision_id": string | null,"id": string,"job_id": string | null,"kind": Database["public"]['Enums']["notification_kind"],"material_request_id": string | null,"proposal_email_id": string | null,"proposal_signature_id": string | null,"recipient_id": string | null,"rfi_id": string | null,"roadblock_id": string | null,"to_leads": boolean,"walk_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action_item_id"?: string | null,"actor_id"?: string | null,"actor_name"?: string,"created_at"?: string,"detail"?: string,"guide_id"?: string | null,"guide_review_id"?: string | null,"guide_revision_id"?: string | null,"id"?: string,"job_id"?: string | null,"kind": Database["public"]['Enums']["notification_kind"],"material_request_id"?: string | null,"proposal_email_id"?: string | null,"proposal_signature_id"?: string | null,"recipient_id"?: string | null,"rfi_id"?: string | null,"roadblock_id"?: string | null,"to_leads"?: boolean,"walk_id"?: string | null
                  }
                  Update: {
                    "action_item_id"?: string | null,"actor_id"?: string | null,"actor_name"?: string,"created_at"?: string,"detail"?: string,"guide_id"?: string | null,"guide_review_id"?: string | null,"guide_revision_id"?: string | null,"id"?: string,"job_id"?: string | null,"kind"?: Database["public"]['Enums']["notification_kind"],"material_request_id"?: string | null,"proposal_email_id"?: string | null,"proposal_signature_id"?: string | null,"recipient_id"?: string | null,"rfi_id"?: string | null,"roadblock_id"?: string | null,"to_leads"?: boolean,"walk_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_action_item_id_fkey"
      columns: ["action_item_id"]
isOneToOne: false
      referencedRelation: "meeting_action_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_guide_review_id_fkey"
      columns: ["guide_review_id"]
isOneToOne: false
      referencedRelation: "guide_reviews"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_guide_revision_id_fkey"
      columns: ["guide_revision_id"]
isOneToOne: false
      referencedRelation: "guide_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_material_request_id_fkey"
      columns: ["material_request_id"]
isOneToOne: false
      referencedRelation: "material_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_proposal_email_id_fkey"
      columns: ["proposal_email_id"]
isOneToOne: false
      referencedRelation: "proposal_emails"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_proposal_signature_id_fkey"
      columns: ["proposal_signature_id"]
isOneToOne: false
      referencedRelation: "proposal_signatures"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_rfi_id_fkey"
      columns: ["rfi_id"]
isOneToOne: false
      referencedRelation: "rfis"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_roadblock_id_fkey"
      columns: ["roadblock_id"]
isOneToOne: false
      referencedRelation: "roadblocks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_walk_id_fkey"
      columns: ["walk_id"]
isOneToOne: false
      referencedRelation: "job_walks"
      referencedColumns: ["id"]
    }
                  ]
                },"person_permissions": {
                  Row: {
                    "allowed": boolean,"perm": Database["public"]['Enums']["permission"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed": boolean,"perm": Database["public"]['Enums']["permission"],"user_id": string
                  }
                  Update: {
                    "allowed"?: boolean,"perm"?: Database["public"]['Enums']["permission"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "person_permissions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_pins": {
                  Row: {
                    "created_at": string,"created_by": string,"device_style": Database["public"]['Enums']["device_style"] | null,"device_type": Database["public"]['Enums']["device_type"] | null,"id": string,"job_file_id": string | null,"job_id": string,"kind": Database["public"]['Enums']["plan_pin_kind"],"label": string,"note": string,"rfi_id": string | null,"roadblock_id": string | null,"sheet_id": string,"task_id": string | null,"x": number,"y": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"job_file_id"?: string | null,"job_id": string,"kind": Database["public"]['Enums']["plan_pin_kind"],"label"?: string,"note"?: string,"rfi_id"?: string | null,"roadblock_id"?: string | null,"sheet_id": string,"task_id"?: string | null,"x": number,"y": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"device_style"?: Database["public"]['Enums']["device_style"] | null,"device_type"?: Database["public"]['Enums']["device_type"] | null,"id"?: string,"job_file_id"?: string | null,"job_id"?: string,"kind"?: Database["public"]['Enums']["plan_pin_kind"],"label"?: string,"note"?: string,"rfi_id"?: string | null,"roadblock_id"?: string | null,"sheet_id"?: string,"task_id"?: string | null,"x"?: number,"y"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_pins_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_pins_job_file_id_fkey"
      columns: ["job_file_id"]
isOneToOne: false
      referencedRelation: "job_files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_pins_rfi_id_fkey"
      columns: ["rfi_id"]
isOneToOne: false
      referencedRelation: "rfis"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_pins_roadblock_id_fkey"
      columns: ["roadblock_id"]
isOneToOne: false
      referencedRelation: "roadblocks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_pins_sheet_id_job_id_fkey"
      columns: ["sheet_id","job_id"]
isOneToOne: false
      referencedRelation: "job_sheets"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "plan_pins_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string,"id": string,"role": Database["public"]['Enums']["user_role"],"role_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name"?: string,"id": string,"role"?: Database["public"]['Enums']["user_role"],"role_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string,"id"?: string,"role"?: Database["public"]['Enums']["user_role"],"role_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"properties": {
                  Row: {
                    "city": string,"country": string,"created_at": string,"custom_fields": NonNullable<Json>,"customer_id": string,"id": string,"is_archived": boolean,"is_billing": boolean,"jobber_id": string,"jobber_url": string,"name": string,"postal_code": string,"province": string,"street1": string,"street2": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city"?: string,"country"?: string,"created_at"?: string,"custom_fields"?: NonNullable<Json>,"customer_id": string,"id"?: string,"is_archived"?: boolean,"is_billing"?: boolean,"jobber_id"?: string,"jobber_url"?: string,"name"?: string,"postal_code"?: string,"province"?: string,"street1"?: string,"street2"?: string
                  }
                  Update: {
                    "city"?: string,"country"?: string,"created_at"?: string,"custom_fields"?: NonNullable<Json>,"customer_id"?: string,"id"?: string,"is_archived"?: boolean,"is_billing"?: boolean,"jobber_id"?: string,"jobber_url"?: string,"name"?: string,"postal_code"?: string,"province"?: string,"street1"?: string,"street2"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_emails": {
                  Row: {
                    "cc": (string)[],"error": string | null,"estimate_id": string,"id": string,"kind": string,"provider_id": string | null,"sent_at": string,"sent_by": string | null,"subject": string,"to_email": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cc"?: (string)[],"error"?: string | null,"estimate_id": string,"id"?: string,"kind": string,"provider_id"?: string | null,"sent_at"?: string,"sent_by"?: string | null,"subject"?: string,"to_email": string,"version_id": string
                  }
                  Update: {
                    "cc"?: (string)[],"error"?: string | null,"estimate_id"?: string,"id"?: string,"kind"?: string,"provider_id"?: string | null,"sent_at"?: string,"sent_by"?: string | null,"subject"?: string,"to_email"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_emails_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_emails_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_emails_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_signatures": {
                  Row: {
                    "accepted_alternate_ids": (string)[],"id": string,"ip": string,"proposal_id": string,"proposal_number": string,"signature_path": string | null,"signed_at": string,"signed_pdf_path": string,"signer_company": string,"signer_name": string,"signer_title": string,"snapshot_sha256": string,"typed": boolean,"user_agent": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_alternate_ids"?: (string)[],"id"?: string,"ip"?: string,"proposal_id": string,"proposal_number": string,"signature_path"?: string | null,"signed_at"?: string,"signed_pdf_path": string,"signer_company"?: string,"signer_name": string,"signer_title"?: string,"snapshot_sha256": string,"typed"?: boolean,"user_agent"?: string
                  }
                  Update: {
                    "accepted_alternate_ids"?: (string)[],"id"?: string,"ip"?: string,"proposal_id"?: string,"proposal_number"?: string,"signature_path"?: string | null,"signed_at"?: string,"signed_pdf_path"?: string,"signer_company"?: string,"signer_name"?: string,"signer_title"?: string,"snapshot_sha256"?: string,"typed"?: boolean,"user_agent"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_signatures_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: true
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    }
                  ]
                },"proposals": {
                  Row: {
                    "created_at": string,"exclusions": string,"first_viewed_at": string | null,"id": string,"inclusions": string,"options": NonNullable<Json>,"phase_ids": (string)[] | null,"price_display": Database["public"]['Enums']["price_display"],"scope": string,"sent_at": string | null,"snapshot": Json | null,"terms": string,"token": string | null,"version_id": string,"view_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"exclusions"?: string,"first_viewed_at"?: string | null,"id"?: string,"inclusions"?: string,"options"?: NonNullable<Json>,"phase_ids"?: (string)[] | null,"price_display"?: Database["public"]['Enums']["price_display"],"scope"?: string,"sent_at"?: string | null,"snapshot"?: Json | null,"terms"?: string,"token"?: string | null,"version_id": string,"view_count"?: number
                  }
                  Update: {
                    "created_at"?: string,"exclusions"?: string,"first_viewed_at"?: string | null,"id"?: string,"inclusions"?: string,"options"?: NonNullable<Json>,"phase_ids"?: (string)[] | null,"price_display"?: Database["public"]['Enums']["price_display"],"scope"?: string,"sent_at"?: string | null,"snapshot"?: Json | null,"terms"?: string,"token"?: string | null,"version_id"?: string,"view_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposals_version_id_fkey"
      columns: ["version_id"]
isOneToOne: true
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"push_cursor": {
                  Row: {
                    "id": boolean,"last_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"last_at": string
                  }
                  Update: {
                    "id"?: boolean,"last_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"p256dh": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"p256dh": string,"user_id"?: string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"p256dh"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_subscriptions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rfi_templates": {
                  Row: {
                    "background": string,"created_at": string,"created_by": string | null,"id": string,"name": string,"responsibility": string,"sections": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "background"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"responsibility"?: string,"sections"?: NonNullable<Json>
                  }
                  Update: {
                    "background"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"responsibility"?: string,"sections"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "rfi_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rfis": {
                  Row: {
                    "answered_at": string | null,"answered_email": string | null,"answered_ip": string | null,"answered_name": string | null,"answered_user_agent": string | null,"answers": Json | null,"background": string,"contact_text": string,"cost_impact": Database["public"]['Enums']["rfi_impact"] | null,"created_at": string,"created_by": string,"customer_id": string,"estimate_id": string | null,"first_viewed_at": string | null,"from_text": string,"id": string,"job_id": string | null,"job_no_text": string,"number": string | null,"project_text": string,"response_needed_by": string | null,"responsibility": string,"schedule_impact": Database["public"]['Enums']["rfi_impact"] | null,"sections": NonNullable<Json>,"sent_at": string | null,"seq": number | null,"site_text": string,"snapshot": Json | null,"status": Database["public"]['Enums']["rfi_status"],"subject": string,"to_text": string,"token": string | null,"view_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "answered_at"?: string | null,"answered_email"?: string | null,"answered_ip"?: string | null,"answered_name"?: string | null,"answered_user_agent"?: string | null,"answers"?: Json | null,"background"?: string,"contact_text"?: string,"cost_impact"?: Database["public"]['Enums']["rfi_impact"] | null,"created_at"?: string,"created_by"?: string,"customer_id": string,"estimate_id"?: string | null,"first_viewed_at"?: string | null,"from_text"?: string,"id"?: string,"job_id"?: string | null,"job_no_text"?: string,"number"?: string | null,"project_text"?: string,"response_needed_by"?: string | null,"responsibility"?: string,"schedule_impact"?: Database["public"]['Enums']["rfi_impact"] | null,"sections"?: NonNullable<Json>,"sent_at"?: string | null,"seq"?: number | null,"site_text"?: string,"snapshot"?: Json | null,"status"?: Database["public"]['Enums']["rfi_status"],"subject"?: string,"to_text"?: string,"token"?: string | null,"view_count"?: number
                  }
                  Update: {
                    "answered_at"?: string | null,"answered_email"?: string | null,"answered_ip"?: string | null,"answered_name"?: string | null,"answered_user_agent"?: string | null,"answers"?: Json | null,"background"?: string,"contact_text"?: string,"cost_impact"?: Database["public"]['Enums']["rfi_impact"] | null,"created_at"?: string,"created_by"?: string,"customer_id"?: string,"estimate_id"?: string | null,"first_viewed_at"?: string | null,"from_text"?: string,"id"?: string,"job_id"?: string | null,"job_no_text"?: string,"number"?: string | null,"project_text"?: string,"response_needed_by"?: string | null,"responsibility"?: string,"schedule_impact"?: Database["public"]['Enums']["rfi_impact"] | null,"sections"?: NonNullable<Json>,"sent_at"?: string | null,"seq"?: number | null,"site_text"?: string,"snapshot"?: Json | null,"status"?: Database["public"]['Enums']["rfi_status"],"subject"?: string,"to_text"?: string,"token"?: string | null,"view_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "rfis_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rfis_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rfis_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rfis_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"roadblocks": {
                  Row: {
                    "author_id": string,"author_name": string,"category": Database["public"]['Enums']["guide_category"] | null,"created_at": string,"guide_id": string | null,"id": string,"job_id": string,"kind": Database["public"]['Enums']["roadblock_kind"],"material_request_id": string | null,"reason": string,"resolution_note": string,"resolved_at": string | null,"resolved_by_name": string,"status": Database["public"]['Enums']["roadblock_status"],"task_id": string | null,"task_status_before": Database["public"]['Enums']["task_status"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name"?: string,"category"?: Database["public"]['Enums']["guide_category"] | null,"created_at"?: string,"guide_id"?: string | null,"id"?: string,"job_id": string,"kind"?: Database["public"]['Enums']["roadblock_kind"],"material_request_id"?: string | null,"reason": string,"resolution_note"?: string,"resolved_at"?: string | null,"resolved_by_name"?: string,"status"?: Database["public"]['Enums']["roadblock_status"],"task_id"?: string | null,"task_status_before"?: Database["public"]['Enums']["task_status"] | null
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"category"?: Database["public"]['Enums']["guide_category"] | null,"created_at"?: string,"guide_id"?: string | null,"id"?: string,"job_id"?: string,"kind"?: Database["public"]['Enums']["roadblock_kind"],"material_request_id"?: string | null,"reason"?: string,"resolution_note"?: string,"resolved_at"?: string | null,"resolved_by_name"?: string,"status"?: Database["public"]['Enums']["roadblock_status"],"task_id"?: string | null,"task_status_before"?: Database["public"]['Enums']["task_status"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "roadblocks_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "roadblocks_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "roadblocks_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "roadblocks_material_request_id_job_id_fkey"
      columns: ["material_request_id","job_id"]
isOneToOne: false
      referencedRelation: "material_requests"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "roadblocks_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "perm": Database["public"]['Enums']["permission"],"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "perm": Database["public"]['Enums']["permission"],"role_id": string
                  }
                  Update: {
                    "perm"?: Database["public"]['Enums']["permission"],"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "base": Database["public"]['Enums']["user_role"],"built_in": boolean,"created_at": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base": Database["public"]['Enums']["user_role"],"built_in"?: boolean,"created_at"?: string,"id"?: string,"name": string
                  }
                  Update: {
                    "base"?: Database["public"]['Enums']["user_role"],"built_in"?: boolean,"created_at"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"settings_audit": {
                  Row: {
                    "actor_id": string | null,"actor_name": string,"area": string,"created_at": string,"id": number,"new": Json | null,"old": Json | null,"perm": Database["public"]['Enums']["permission"] | null,"role_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_name"?: string,"area": string,"created_at"?: string,"id"?: never,"new"?: Json | null,"old"?: Json | null,"perm"?: Database["public"]['Enums']["permission"] | null,"role_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_name"?: string,"area"?: string,"created_at"?: string,"id"?: never,"new"?: Json | null,"old"?: Json | null,"perm"?: Database["public"]['Enums']["permission"] | null,"role_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "settings_audit_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"site_credential_versions": {
                  Row: {
                    "changed_at": string,"changed_by": string,"credential_id": string,"id": string,"key_id": string,"notes_ciphertext": string | null,"notes_nonce": string | null,"secret_ciphertext": string,"secret_nonce": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by": string,"credential_id": string,"id"?: string,"key_id": string,"notes_ciphertext"?: string | null,"notes_nonce"?: string | null,"secret_ciphertext": string,"secret_nonce": string,"username"?: string
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string,"credential_id"?: string,"id"?: string,"key_id"?: string,"notes_ciphertext"?: string | null,"notes_nonce"?: string | null,"secret_ciphertext"?: string,"secret_nonce"?: string,"username"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_credential_versions_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_credential_versions_credential_id_fkey"
      columns: ["credential_id"]
isOneToOne: false
      referencedRelation: "site_credentials"
      referencedColumns: ["id"]
    }
                  ]
                },"site_credentials": {
                  Row: {
                    "created_at": string,"created_by": string,"deleted_at": string | null,"device_id": string | null,"id": string,"key_id": string,"kind": string,"name": string,"notes_ciphertext": string | null,"notes_nonce": string | null,"property_id": string,"secret_ciphertext": string,"secret_nonce": string,"updated_at": string,"updated_by": string,"url": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"deleted_at"?: string | null,"device_id"?: string | null,"id"?: string,"key_id": string,"kind": string,"name": string,"notes_ciphertext"?: string | null,"notes_nonce"?: string | null,"property_id": string,"secret_ciphertext": string,"secret_nonce": string,"updated_at"?: string,"updated_by": string,"url"?: string,"username"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"deleted_at"?: string | null,"device_id"?: string | null,"id"?: string,"key_id"?: string,"kind"?: string,"name"?: string,"notes_ciphertext"?: string | null,"notes_nonce"?: string | null,"property_id"?: string,"secret_ciphertext"?: string,"secret_nonce"?: string,"updated_at"?: string,"updated_by"?: string,"url"?: string,"username"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_credentials_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_credentials_device_id_property_id_fkey"
      columns: ["device_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "site_credentials_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_credentials_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"site_file_texts": {
                  Row: {
                    "body": string,"extracted_at": string,"file_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"extracted_at"?: string,"file_id": string
                  }
                  Update: {
                    "body"?: string,"extracted_at"?: string,"file_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_file_texts_file_id_fkey"
      columns: ["file_id"]
isOneToOne: true
      referencedRelation: "site_files"
      referencedColumns: ["id"]
    }
                  ]
                },"site_files": {
                  Row: {
                    "created_at": string,"device_id": string | null,"file_name": string,"id": string,"kind": Database["public"]['Enums']["site_file_kind"],"mime_type": string | null,"property_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"device_id"?: string | null,"file_name": string,"id"?: string,"kind": Database["public"]['Enums']["site_file_kind"],"mime_type"?: string | null,"property_id": string,"size_bytes"?: number,"storage_path": string,"uploaded_by"?: string
                  }
                  Update: {
                    "created_at"?: string,"device_id"?: string | null,"file_name"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["site_file_kind"],"mime_type"?: string | null,"property_id"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_files_device_id_property_id_fkey"
      columns: ["device_id","property_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "site_files_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"site_notes": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"created_at": string,"id": string,"property_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string,"author_name"?: string,"body": string,"created_at"?: string,"id"?: string,"property_id": string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"id"?: string,"property_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "site_notes_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"suppliers": {
                  Row: {
                    "created_at": string,"email": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email"?: string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"takeoff_drawings": {
                  Row: {
                    "created_at": string,"estimate_id": string,"file_name": string,"id": string,"page_count": number,"size_bytes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"estimate_id": string,"file_name"?: string,"id"?: string,"page_count": number,"size_bytes": number
                  }
                  Update: {
                    "created_at"?: string,"estimate_id"?: string,"file_name"?: string,"id"?: string,"page_count"?: number,"size_bytes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "takeoff_drawings_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    }
                  ]
                },"takeoff_marks": {
                  Row: {
                    "created_at": string,"id": string,"line_id": string,"points": NonNullable<Json>,"sheet_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"line_id": string,"points": NonNullable<Json>,"sheet_id": string,"version_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"line_id"?: string,"points"?: NonNullable<Json>,"sheet_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "takeoff_marks_line_id_version_id_fkey"
      columns: ["line_id","version_id"]
isOneToOne: false
      referencedRelation: "estimate_lines"
      referencedColumns: ["id","version_id"]
    },{
      foreignKeyName: "takeoff_marks_sheet_id_fkey"
      columns: ["sheet_id"]
isOneToOne: false
      referencedRelation: "takeoff_sheets"
      referencedColumns: ["id"]
    }
                  ]
                },"takeoff_sheet_states": {
                  Row: {
                    "ft_per_pt": number | null,"is_done": boolean,"sheet_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ft_per_pt"?: number | null,"is_done"?: boolean,"sheet_id": string,"version_id": string
                  }
                  Update: {
                    "ft_per_pt"?: number | null,"is_done"?: boolean,"sheet_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "takeoff_sheet_states_sheet_id_fkey"
      columns: ["sheet_id"]
isOneToOne: false
      referencedRelation: "takeoff_sheets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "takeoff_sheet_states_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"takeoff_sheets": {
                  Row: {
                    "created_at": string,"drawing_id": string,"id": string,"images": NonNullable<Json>,"name": string,"page_box": (number)[],"page_no": number,"page_rotate": number,"rotation": number,"user_unit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"drawing_id": string,"id"?: string,"images": NonNullable<Json>,"name"?: string,"page_box": (number)[],"page_no": number,"page_rotate": number,"rotation"?: number,"user_unit"?: number
                  }
                  Update: {
                    "created_at"?: string,"drawing_id"?: string,"id"?: string,"images"?: NonNullable<Json>,"name"?: string,"page_box"?: (number)[],"page_no"?: number,"page_rotate"?: number,"rotation"?: number,"user_unit"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "takeoff_sheets_drawing_id_fkey"
      columns: ["drawing_id"]
isOneToOne: false
      referencedRelation: "takeoff_drawings"
      referencedColumns: ["id"]
    }
                  ]
                },"task_assignees": {
                  Row: {
                    "created_at": string,"job_id": string,"task_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"job_id": string,"task_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"job_id"?: string,"task_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_assignees_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "task_assignees_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"task_guides": {
                  Row: {
                    "added_by": string | null,"created_at": string,"guide_id": string,"job_id": string,"must_read": boolean,"task_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"guide_id": string,"job_id": string,"must_read"?: boolean,"task_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"guide_id"?: string,"job_id"?: string,"must_read"?: boolean,"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_guides_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_guides_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_guides_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"task_instruction_reads": {
                  Row: {
                    "id": string,"instruction_hash": string,"job_id": string,"read_at": string,"recorded_at": string,"task_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"instruction_hash": string,"job_id": string,"read_at"?: string,"recorded_at"?: string,"task_id": string,"user_id"?: string
                  }
                  Update: {
                    "id"?: string,"instruction_hash"?: string,"job_id"?: string,"read_at"?: string,"recorded_at"?: string,"task_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_instruction_reads_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "task_instruction_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"task_line_items": {
                  Row: {
                    "created_at": string,"job_id": string,"job_material_id": string,"quantity": number | null,"task_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"job_id": string,"job_material_id": string,"quantity"?: number | null,"task_id": string
                  }
                  Update: {
                    "created_at"?: string,"job_id"?: string,"job_material_id"?: string,"quantity"?: number | null,"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_line_items_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_line_items_job_material_id_fkey"
      columns: ["job_material_id"]
isOneToOne: false
      referencedRelation: "job_materials"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_line_items_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"due_date": string | null,"id": string,"job_id": string,"milestone_id": string | null,"priority": Database["public"]['Enums']["task_priority"],"progress_done": number,"progress_total": number | null,"progress_unit": string,"punch": boolean,"requires_photo": boolean,"section_id": string | null,"sort_order": number,"special_instruction": string,"status": Database["public"]['Enums']["task_status"],"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"due_date"?: string | null,"id"?: string,"job_id": string,"milestone_id"?: string | null,"priority"?: Database["public"]['Enums']["task_priority"],"progress_done"?: number,"progress_total"?: number | null,"progress_unit"?: string,"punch"?: boolean,"requires_photo"?: boolean,"section_id"?: string | null,"sort_order"?: number,"special_instruction"?: string,"status"?: Database["public"]['Enums']["task_status"],"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"due_date"?: string | null,"id"?: string,"job_id"?: string,"milestone_id"?: string | null,"priority"?: Database["public"]['Enums']["task_priority"],"progress_done"?: number,"progress_total"?: number | null,"progress_unit"?: string,"punch"?: boolean,"requires_photo"?: boolean,"section_id"?: string | null,"sort_order"?: number,"special_instruction"?: string,"status"?: Database["public"]['Enums']["task_status"],"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_milestone_fkey"
      columns: ["milestone_id","job_id"]
isOneToOne: false
      referencedRelation: "job_milestones"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "tasks_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "estimate_sections"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entries": {
                  Row: {
                    "checkin_accuracy_m": number | null,"checkin_lat": number | null,"checkin_lng": number | null,"checkin_location_status": string,"checkout_accuracy_m": number | null,"checkout_lat": number | null,"checkout_lng": number | null,"corrected_at": string | null,"correction_note": string,"created_at": string,"end_was_entered": boolean,"ended_at": string | null,"id": string,"job_id": string,"note": string,"started_at": string,"task_id": string | null,"user_id": string,"user_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checkin_accuracy_m"?: number | null,"checkin_lat"?: number | null,"checkin_lng"?: number | null,"checkin_location_status"?: string,"checkout_accuracy_m"?: number | null,"checkout_lat"?: number | null,"checkout_lng"?: number | null,"corrected_at"?: string | null,"correction_note"?: string,"created_at"?: string,"end_was_entered"?: boolean,"ended_at"?: string | null,"id"?: string,"job_id": string,"note"?: string,"started_at"?: string,"task_id"?: string | null,"user_id": string,"user_name"?: string
                  }
                  Update: {
                    "checkin_accuracy_m"?: number | null,"checkin_lat"?: number | null,"checkin_lng"?: number | null,"checkin_location_status"?: string,"checkout_accuracy_m"?: number | null,"checkout_lat"?: number | null,"checkout_lng"?: number | null,"corrected_at"?: string | null,"correction_note"?: string,"created_at"?: string,"end_was_entered"?: boolean,"ended_at"?: string | null,"id"?: string,"job_id"?: string,"note"?: string,"started_at"?: string,"task_id"?: string | null,"user_id"?: string,"user_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entries_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entries_task_id_job_id_fkey"
      columns: ["task_id","job_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","job_id"]
    },{
      foreignKeyName: "time_entries_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"time_entry_changes": {
                  Row: {
                    "action": string,"changed_by": string,"changed_by_name": string,"created_at": string,"id": string,"job_id": string,"new_row": Json | null,"old_row": Json | null,"time_entry_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"id"?: string,"job_id": string,"new_row"?: Json | null,"old_row"?: Json | null,"time_entry_id": string
                  }
                  Update: {
                    "action"?: string,"changed_by"?: string,"changed_by_name"?: string,"created_at"?: string,"id"?: string,"job_id"?: string,"new_row"?: Json | null,"old_row"?: Json | null,"time_entry_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_entry_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "time_entry_changes_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"vault_note_reviews": {
                  Row: {
                    "body_mac": string,"credential_id": string | null,"id": string,"key_id": string | null,"note_id": string,"note_kind": string,"original_ciphertext": string | null,"original_nonce": string | null,"reviewed_at": string,"reviewed_by": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body_mac": string,"credential_id"?: string | null,"id"?: string,"key_id"?: string | null,"note_id": string,"note_kind": string,"original_ciphertext"?: string | null,"original_nonce"?: string | null,"reviewed_at"?: string,"reviewed_by": string,"status": string
                  }
                  Update: {
                    "body_mac"?: string,"credential_id"?: string | null,"id"?: string,"key_id"?: string | null,"note_id"?: string,"note_kind"?: string,"original_ciphertext"?: string | null,"original_nonce"?: string | null,"reviewed_at"?: string,"reviewed_by"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vault_note_reviews_credential_id_fkey"
      columns: ["credential_id"]
isOneToOne: false
      referencedRelation: "site_credentials"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vault_note_reviews_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"vault_note_strips": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"jobber_id": string,"line_mac": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"id"?: string,"jobber_id": string,"line_mac": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"jobber_id"?: string,"line_mac"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vault_note_strips_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vault_note_strips_jobber_id_fkey"
      columns: ["jobber_id"]
isOneToOne: false
      referencedRelation: "jobber_notes"
      referencedColumns: ["jobber_id"]
    }
                  ]
                },"vault_used_tokens": {
                  Row: {
                    "expires_at": string,"jti": string
                  }
                  ComputedFields: never
                  Insert: {
                    "expires_at": string,"jti": string
                  }
                  Update: {
                    "expires_at"?: string,"jti"?: string
                  }
                  Relationships: [
                    
                  ]
                },"webauthn_credentials": {
                  Row: {
                    "counter": number,"created_at": string,"credential_id": string,"device_name": string,"id": string,"last_used_at": string | null,"public_key": string,"transports": (string)[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "counter"?: number,"created_at"?: string,"credential_id": string,"device_name"?: string,"id"?: string,"last_used_at"?: string | null,"public_key": string,"transports"?: (string)[],"user_id": string
                  }
                  Update: {
                    "counter"?: number,"created_at"?: string,"credential_id"?: string,"device_name"?: string,"id"?: string,"last_used_at"?: string | null,"public_key"?: string,"transports"?: (string)[],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "webauthn_credentials_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_estimate":
{ Args: { "p_alternate_ids": (string)[],"p_estimate_id": string,"p_value_cents": number }; Returns: undefined
                           },
"accept_estimate_to_job":
{ Args: { "p_alternate_ids": (string)[],"p_baseline": Json,"p_estimate_id": string,"p_job_number"?: number,"p_jobber_job_id"?: string,"p_materials": Json,"p_value_cents": number }; Returns: string
                           },
"accept_project_to_jobs":
{ Args: { "p_job_number"?: number,"p_jobber_job_id"?: string,"p_phases": Json,"p_project_id": string }; Returns: (string)[]
                           },
"add_assembly_line":
{ Args: { "p_components": Json,"p_line": Json }; Returns: undefined
                           },
"add_change_order":
{ Args: { "p_job_id": string,"p_source_estimate_id"?: string,"p_title": string }; Returns: string
                           },
"add_job_sheet":
{ Args: { "p_job": string,"p_meta": Json,"p_page_no": number,"p_sheet_id": string,"p_upload": string }; Returns: string
                           },
"add_person_profile":
{ Args: { "p_id": string,"p_name": string,"p_role": string }; Returns: undefined
                           },
"add_phase":
{ Args: { "p_project_id": string,"p_source_estimate_id"?: string,"p_title": string }; Returns: string
                           },
"add_sheet":
{ Args: { "p_estimate_id": string,"p_file_name": string,"p_id": string,"p_images": Json,"p_name": string,"p_page_box": (number)[],"p_page_count": number,"p_page_no": number,"p_page_rotate": number,"p_size_bytes": number,"p_user_unit": number }; Returns: string
                           },
"answer_rfi":
{ Args: { "p_answers": Json,"p_email": string,"p_ip": string,"p_name": string,"p_token": string,"p_user_agent": string }; Returns: string
                           },
"apply_customer_sync":
{ Args: { "p_customers": Json,"p_properties": Json }; Returns: {
              "archived": number,"customers": number,"properties": number
            }[]
                           },
"apply_look_ahead_move":
{ Args: { "p_add_people": (string)[],"p_add_tasks": Json,"p_ends_at": string,"p_remove_people": (string)[],"p_remove_tasks": Json,"p_starts_at": string,"p_visit_id": string }; Returns: undefined
                           },
"approve_change_order":
{ Args: { "p_alternate_ids": (string)[],"p_approved_by": string,"p_baseline": Json,"p_estimate_id": string,"p_materials": Json,"p_method": string,"p_note"?: string,"p_value_cents": number }; Returns: string
                           },
"approve_step_photo":
{ Args: { "p_id": string }; Returns: string
                           },
"check_out":
{ Args: { "p_accuracy_m"?: number,"p_entry_id": string,"p_lat"?: number,"p_left_at"?: string,"p_lng"?: number }; Returns: {
              "checkin_accuracy_m": number | null,
"checkin_lat": number | null,
"checkin_lng": number | null,
"checkin_location_status": string,
"checkout_accuracy_m": number | null,
"checkout_lat": number | null,
"checkout_lng": number | null,
"corrected_at": string | null,
"correction_note": string,
"created_at": string,
"end_was_entered": boolean,
"ended_at": string | null,
"id": string,
"job_id": string,
"note": string,
"started_at": string,
"task_id": string | null,
"user_id": string,
"user_name": string
            }
                          SetofOptions: {
        from: "*"
        to: "time_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"claim_jobber_refresh":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"claim_jobber_sync":
{ Args: { "p_force": boolean }; Returns: boolean
                           },
"clock_in_by_job_number":
{ Args: { "p_accuracy_m"?: number,"p_entry_id": string,"p_job_input": string,"p_lat"?: number,"p_lng"?: number,"p_location_status"?: string }; Returns: {
              "checkin_accuracy_m": number | null,
"checkin_lat": number | null,
"checkin_lng": number | null,
"checkin_location_status": string,
"checkout_accuracy_m": number | null,
"checkout_lat": number | null,
"checkout_lng": number | null,
"corrected_at": string | null,
"correction_note": string,
"created_at": string,
"end_was_entered": boolean,
"ended_at": string | null,
"id": string,
"job_id": string,
"note": string,
"started_at": string,
"task_id": string | null,
"user_id": string,
"user_name": string
            }
                          SetofOptions: {
        from: "*"
        to: "time_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"confirm_material_fulfillment":
{ Args: { "p_action": string,"p_po_id": string }; Returns: {
              "carrier": string,
"created_at": string,
"expected_date": string | null,
"fulfillment_method": string,
"id": string,
"job_id": string,
"notes": string,
"picked_up_at": string | null,
"picked_up_by": string | null,
"pickup_location": string,
"pickup_ready_at": string | null,
"pickup_ref": string,
"po_number": string,
"receive_location_id": string | null,
"sent_by_name": string,
"sent_how": string | null,
"sent_on": string | null,
"staging_location": string,
"status": string,
"supplier_id": string | null,
"tracking_number": string,
"updated_at": string,
"vendor_name": string,
"verified_on_site_at": string | null,
"verified_on_site_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"convert_job_walk_to_estimate":
{ Args: { "p_walk_id": string }; Returns: string
                           },
"copy_estimate":
{ Args: { "p_customer_id": string,"p_estimate_id": string,"p_property_id": string,"p_title": string }; Returns: string
                           },
"create_estimate":
{ Args: { "p_customer_id"?: string,"p_is_template"?: boolean,"p_property_id"?: string,"p_source_estimate_id"?: string,"p_title": string }; Returns: string
                           },
"create_job":
{ Args: { "p_baseline": Json,"p_estimate_id": string,"p_job_number"?: number,"p_jobber_job_id"?: string,"p_materials": Json }; Returns: string
                           },
"create_job_from_site":
{ Args: { "p_customer_id": string,"p_details": string,"p_job_number"?: number,"p_jobber_job_id"?: string,"p_property_id": string,"p_title": string }; Returns: string
                           },
"create_pinned_device":
{ Args: { "p_job": string,"p_label"?: string,"p_note"?: string,"p_sheet": string,"p_style"?: Database["public"]['Enums']["device_style"],"p_type": Database["public"]['Enums']["device_type"],"p_x": number,"p_y": number }; Returns: string
                           },
"create_pinned_photo":
{ Args: { "p_job": string,"p_mime": string,"p_sheet": string,"p_size": number,"p_storage_path": string,"p_x": number,"p_y": number }; Returns: string
                           },
"create_pinned_problem":
{ Args: { "p_job": string,"p_kind": Database["public"]['Enums']["roadblock_kind"],"p_reason": string,"p_sheet": string,"p_task"?: string,"p_x": number,"p_y": number }; Returns: string
                           },
"create_pinned_task":
{ Args: { "p_description"?: string,"p_due"?: string,"p_job": string,"p_priority"?: Database["public"]['Enums']["task_priority"],"p_sheet": string,"p_title": string,"p_x": number,"p_y": number }; Returns: string
                           },
"create_project":
{ Args: { "p_customer_id": string,"p_property_id"?: string,"p_title": string }; Returns: string
                           },
"create_service_call":
{ Args: { "p_customer_id": string,"p_details"?: string,"p_device_id"?: string,"p_property_id": string,"p_title": string,"p_warranty"?: boolean,"p_warranty_of_job_id"?: string }; Returns: string
                           },
"delete_drawing":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_pin":
{ Args: { "p_pin": string }; Returns: undefined
                           },
"delete_role":
{ Args: { "p_id": string }; Returns: undefined
                           },
"effective_permissions":
{ Args: { "p_user": string }; Returns: (Database["public"]['Enums']["permission"])[]
                           },
"generate_job_pos_for_new_material":
{ Args: { "p_job_id": string }; Returns: number
                           },
"generate_job_pos_from_bom":
{ Args: { "p_job_id": string }; Returns: number
                           },
"get_proposal_by_token":
{ Args: { "p_token": string }; Returns: Json
                           },
"get_rfi_by_token":
{ Args: { "p_token": string }; Returns: Json
                           },
"house_standards":
{ Args: Record<PropertyKey, never>; Returns: {
              "cable_ft_per_camera": number,"cable_ft_per_drop": number,"cable_ft_per_reader": number,"cable_ft_per_wap": number,"default_cable_waste_bp": number,"default_material_markup_bp": number,"default_material_waste_bp": number,"margin_floor_bp": number,"service_loop_ft": number
            }[]
                           },
"import_jobber_items":
{ Args: { "p_items": Json }; Returns: {
              "imported": number,"skipped": number
            }[]
                           },
"import_jobber_job_details":
{ Args: { "p_expenses": Json,"p_job_ids": (string)[],"p_line_items": Json,"p_partial"?: Json,"p_time_entries": Json,"p_visits": Json }; Returns: {
              "jobs": number
            }[]
                           },
"import_jobber_jobs":
{ Args: { "p_jobs": Json,"p_notes": Json }; Returns: {
              "imported": number
            }[]
                           },
"import_meeting_report":
{ Args: { "p": Json }; Returns: Json
                           },
"job_bom":
{ Args: { "p_estimate_id": string }; Returns: Json
                           },
"job_budget":
{ Args: { "p_job_id"?: string }; Returns: {
              "estimate_number": number,"is_alternate": boolean,"job_id": string,"labour_hours": number,"material_cost_cents": number,"project_title": string,"section_id": string,"section_name": string,"sort_order": number,"version_no": number
            }[]
                           },
"job_device_marks":
{ Args: { "p_job": string }; Returns: {
              "device_style": Database["public"]['Enums']["device_style"],"device_type": Database["public"]['Enums']["device_type"],"item_name": string,"job_sheet_id": string,"mark_id": string,"slot_label": string,"x": number,"y": number
            }[]
                           },
"job_flow_counts":
{ Args: { "p_job_id"?: string }; Returns: {
              "has_checkin": boolean,"has_visit": boolean,"job_id": string,"unordered_count": number
            }[]
                           },
"job_hours_used":
{ Args: { "p_job_ids"?: (string)[] }; Returns: {
              "hours": number,"job_id": string,"section_id": string
            }[]
                           },
"job_last_checkout":
{ Args: { "p_job_ids"?: (string)[] }; Returns: {
              "job_id": string,"last_checkout": string
            }[]
                           },
"job_material_actuals":
{ Args: { "p_job_ids"?: (string)[] }; Returns: {
              "job_id": string,"material_cost_cents": number,"uncosted_lines": number
            }[]
                           },
"job_package_feet":
{ Args: { "p_job_id": string }; Returns: {
              "item_id": string,"package_feet": number
            }[]
                           },
"job_rfi_pins":
{ Args: { "p_job": string }; Returns: {
              "number": string,"pin_id": string,"status": Database["public"]['Enums']["rfi_status"],"subject": string
            }[]
                           },
"link_my_action_items":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"list_crew_catalog_items":
{ Args: Record<PropertyKey, never>; Returns: {
              "id": string,"manufacturer": string,"name": string,"part_number": string,"unit": string
            }[]
                           },
"mark_materials_ordered":
{ Args: { "p_ids": (string)[],"p_note"?: string }; Returns: number
                           },
"mark_notifications_read":
{ Args: { "p_ids"?: (string)[] }; Returns: number
                           },
"mark_po_sent":
{ Args: { "p_carrier": string,"p_expected": string,"p_how": string,"p_notes": string,"p_pickup_location": string,"p_pickup_ready_at": string,"p_pickup_ref": string,"p_po_id": string,"p_po_number": string,"p_sent_on": string,"p_tracking": string }; Returns: {
              "carrier": string,
"created_at": string,
"expected_date": string | null,
"fulfillment_method": string,
"id": string,
"job_id": string,
"notes": string,
"picked_up_at": string | null,
"picked_up_by": string | null,
"pickup_location": string,
"pickup_ready_at": string | null,
"pickup_ref": string,
"po_number": string,
"receive_location_id": string | null,
"sent_by_name": string,
"sent_how": string | null,
"sent_on": string | null,
"staging_location": string,
"status": string,
"supplier_id": string | null,
"tracking_number": string,
"updated_at": string,
"vendor_name": string,
"verified_on_site_at": string | null,
"verified_on_site_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "job_purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_proposal_viewed":
{ Args: { "p_token": string }; Returns: undefined
                           },
"mark_rfi_viewed":
{ Args: { "p_token": string }; Returns: undefined
                           },
"move_pin":
{ Args: { "p_pin": string,"p_x": number,"p_y": number }; Returns: undefined
                           },
"my_permissions":
{ Args: Record<PropertyKey, never>; Returns: (Database["public"]['Enums']["permission"])[]
                           },
"next_job_number":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"pin_rfi":
{ Args: { "p_job": string,"p_rfi": string,"p_sheet": string,"p_x": number,"p_y": number }; Returns: string
                           },
"publish_guide_revision":
{ Args: { "p_over_newer"?: boolean,"p_revision_id": string }; Returns: undefined
                           },
"publish_project_proposal":
{ Args: { "p_phase_ids": (string)[],"p_project_id": string,"p_snapshot": Json,"p_token": string }; Returns: undefined
                           },
"publish_proposal":
{ Args: { "p_snapshot": Json,"p_token": string,"p_version_id": string }; Returns: undefined
                           },
"push_audience":
{ Args: { "p_roadblocks": (string)[] }; Returns: {
              "created_at": string,"id": string,"roadblocks": (string)[],"role": Database["public"]['Enums']["user_role"],"sees_bids": boolean
            }[]
                           },
"quick_search":
{ Args: { "q": string }; Returns: {
              "detail": string,"id": string,"kind": string,"label": string
            }[]
                           },
"receive_inventory":
{ Args: { "p_lines": Json,"p_location": string }; Returns: number
                           },
"record_access_change":
{ Args: { "p_check_only"?: boolean,"p_removed": boolean,"p_user": string }; Returns: undefined
                           },
"record_access_event":
{ Args: { "p_event": string,"p_user": string }; Returns: undefined
                           },
"record_inventory_transaction":
{ Args: { "p_bin_location"?: string,"p_from_location_id"?: string,"p_item_id": string,"p_job_id"?: string,"p_min_quantity"?: number,"p_note"?: string,"p_quantity": number,"p_request_id"?: string,"p_to_location_id"?: string,"p_type": string }; Returns: {
              "created_at": string,
"from_location_id": string | null,
"id": string,
"item_id": string,
"job_id": string | null,
"note": string,
"performed_by": string | null,
"performed_by_name": string,
"quantity": number,
"request_id": string | null,
"to_location_id": string | null,
"transaction_type": string
            }
                          SetofOptions: {
        from: "*"
        to: "inventory_transactions"
        isOneToOne: true
        isSetofReturn: false
      } },
"report_roadblock":
{ Args: { "p_id": string,"p_job_id": string,"p_material_request_id"?: string,"p_reason": string,"p_task_id"?: string }; Returns: {
              "author_id": string,
"author_name": string,
"category": Database["public"]['Enums']["guide_category"] | null,
"created_at": string,
"guide_id": string | null,
"id": string,
"job_id": string,
"kind": Database["public"]['Enums']["roadblock_kind"],
"material_request_id": string | null,
"reason": string,
"resolution_note": string,
"resolved_at": string | null,
"resolved_by_name": string,
"status": Database["public"]['Enums']["roadblock_status"],
"task_id": string | null,
"task_status_before": Database["public"]['Enums']["task_status"] | null
            }
                          SetofOptions: {
        from: "*"
        to: "roadblocks"
        isOneToOne: true
        isSetofReturn: false
      } },
"restore_record":
{ Args: { "p_id": string,"p_kind": string }; Returns: undefined
                           },
"revise_estimate":
{ Args: { "p_estimate_id": string }; Returns: string
                           },
"save_house_standards":
{ Args: { "p": Json }; Returns: undefined
                           },
"save_lines_as_assembly":
{ Args: { "p_category": string,"p_description": string,"p_name": string,"p_parts": Json,"p_tags": (string)[] }; Returns: string
                           },
"save_push_subscription":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string }; Returns: undefined
                           },
"save_role":
{ Args: { "p_base"?: Database["public"]['Enums']["user_role"],"p_copy_from"?: string,"p_id"?: string,"p_name"?: string }; Returns: string
                           },
"search_guides":
{ Args: { "p_query": string }; Returns: {
              "guide_id": string,"rank": number
            }[]
                           },
"search_site":
{ Args: { "p_customer_id": string,"p_property_id": string,"p_query": string }; Returns: {
              "id": string,"kind": string,"rank": number,"snippet": string,"storage_path": string,"title": string
            }[]
                           },
"search_sites":
{ Args: { "q": string }; Returns: {
              "address": string,"customer_name": string,"is_archived": boolean,"matched": string,"property_id": string,"snippet": string
            }[]
                           },
"seed_job_sheets":
{ Args: { "p_job": string }; Returns: number
                           },
"send_rfi":
{ Args: { "p_rfi": string,"p_snapshot": Json,"p_token": string }; Returns: string
                           },
"service_call_site":
{ Args: { "p_property_id": string }; Returns: Json
                           },
"set_action_item_done":
{ Args: { "p_done": boolean,"p_id": string }; Returns: undefined
                           },
"set_check_rule_param":
{ Args: { "p_id": string,"p_key": string,"p_value": number }; Returns: boolean
                           },
"set_person_permissions":
{ Args: { "p_allow": (Database["public"]['Enums']["permission"])[],"p_deny": (Database["public"]['Enums']["permission"])[],"p_user": string }; Returns: undefined
                           },
"set_person_role":
{ Args: { "p_role": string,"p_user": string }; Returns: undefined
                           },
"set_role_permissions":
{ Args: { "p_perms": (Database["public"]['Enums']["permission"])[],"p_role": string }; Returns: undefined
                           },
"sign_proposal":
{ Args: { "p_alternate_ids": (string)[],"p_ip": string,"p_signature_path": string,"p_signed_at": string,"p_signed_pdf_path": string,"p_signer_company": string,"p_signer_name": string,"p_signer_title": string,"p_snapshot_sha256": string,"p_token": string,"p_typed": boolean,"p_user_agent": string }; Returns: string
                           },
"site_other_jobs":
{ Args: { "p_job_id": string }; Returns: {
              "id": string,"job_number": number,"phase_no": number,"status": Database["public"]['Enums']["job_status"],"title": string
            }[]
                           },
"site_summaries":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"start_guide":
{ Args: { "p_category": Database["public"]['Enums']["guide_category"],"p_title": string }; Returns: string
                           },
"start_guide_revision":
{ Args: { "p_guide_id": string }; Returns: string
                           },
"trash_list":
{ Args: Record<PropertyKey, never>; Returns: {
              "deleted_at": string,"deleted_by": string,"deleted_by_name": string,"kind": string,"label": string,"record_id": string
            }[]
                           },
"trash_record":
{ Args: { "p_id": string,"p_kind": string }; Returns: undefined
                           },
"unmark_materials_ordered":
{ Args: { "p_ids": (string)[] }; Returns: number
                           },
"unread_notification_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"vault_events":
{ Args: { "p_action"?: string,"p_before_id"?: number,"p_limit"?: number,"p_property"?: string,"p_user"?: string }; Returns: {
              "about_name": string,"action": string,"at": string,"credential_id": string,"device_name": string,"id": number,"ip": string,"login_name": string,"method": string,"property_id": string,"site": string,"user_agent": string,"user_id": string,"user_name": string
            }[]
                           },
"vault_gate":
{ Args: { "p_action": string,"p_count_actions": (string)[],"p_credential": string,"p_device_name": string,"p_ip": string,"p_limit": number,"p_method": string,"p_passkey": string,"p_property": string,"p_user": string,"p_user_agent": string }; Returns: boolean
                           },
"vault_move_note":
{ Args: { "p_actor": string,"p_body_mac": string,"p_device_name": string,"p_id": string,"p_ip": string,"p_key_id": string,"p_kind": string,"p_line_macs"?: (string)[],"p_method": string,"p_name": string,"p_new_body": string,"p_note_id": string,"p_note_kind": string,"p_notes": string,"p_notes_nonce": string,"p_old_body": string,"p_original": string,"p_original_key_id": string,"p_original_nonce": string,"p_passkey": string,"p_property": string,"p_secret": string,"p_secret_nonce": string,"p_url": string,"p_user_agent": string,"p_username": string }; Returns: string
                           },
"vault_notify_device_added":
{ Args: { "p_detail": string,"p_user": string }; Returns: number
                           },
"vault_revealed_by":
{ Args: { "p_user": string }; Returns: {
              "changed_since": boolean,"credential_id": string,"deleted": boolean,"last_revealed": string,"login_name": string,"property_id": string,"site": string
            }[]
                           },
"vault_save_login":
{ Args: { "p_action"?: string,"p_actor": string,"p_device": string,"p_device_name": string,"p_id": string,"p_ip": string,"p_key_id": string,"p_kind": string,"p_method": string,"p_name": string,"p_notes": string,"p_notes_nonce": string,"p_passkey": string,"p_property": string,"p_secret": string,"p_secret_changed"?: boolean,"p_secret_nonce": string,"p_url": string,"p_user_agent": string,"p_username": string }; Returns: string
                           },
"visit_crew":
{ Args: { "p_schedule_ids": (string)[] }; Returns: {
              "first_name": string,"initials": string,"schedule_id": string
            }[]
                           },
"walk_camera_items":
{ Args: Record<PropertyKey, never>; Returns: {
              "device_style": Database["public"]['Enums']["device_style"],"hfov_deg": number,"id": string,"name": string
            }[]
                           }
          }
          Enums: {
            "cable_kind": "cat_copper"|"fiber"|"composite_reader"|"coax"|"speaker"|"other","check_scope": "section"|"estimate","check_severity": "note"|"warning","closeout_check": "as_builts"|"test_aim"|"walkthrough","device_event_kind": "serviced"|"config_changed"|"rma_sent"|"rma_back"|"replaced"|"removed"|"note","device_status": "active"|"replaced"|"removed","device_style": "dome"|"bullet"|"turret"|"ptz"|"fisheye"|"multisensor"|"lpr"|"box"|"reader_standard"|"reader_keypad","device_type": "camera"|"card_reader"|"electric_strike"|"maglock"|"lock_power_supply"|"rex"|"door_contact"|"access_controller"|"fire_alarm_interface"|"wap"|"data_drop"|"cable"|"poe_switch"|"poe_injector"|"camera_power_supply"|"nvr"|"nvr_licence"|"hard_drive"|"patch_panel"|"ups"|"cable_support"|"conduit"|"firestop"|"display"|"mount"|"intrusion_panel"|"keypad"|"motion_pir"|"glass_break"|"siren"|"intercom"|"gate_operator"|"speaker"|"amplifier"|"media_converter"|"enclosure"|"programming_labour"|"other","estimate_status": "draft"|"sent"|"viewed"|"accepted"|"declined"|"expired","field_source": "roadblock"|"note"|"report"|"comment"|"task_photo","guide_category": "cameras"|"access_control"|"cabling"|"intrusion"|"audio_av"|"networking"|"safety"|"company","guide_file_kind": "photo"|"attachment","guide_review_reason": "out_of_date"|"step_wrong"|"missing_step"|"unsafe"|"other","guide_review_status": "open"|"updated"|"no_change","guide_revision_status": "draft"|"submitted"|"sent_back"|"declined"|"published"|"superseded","item_measure": "count"|"length","job_file_kind": "print"|"office"|"photo","job_kind": "install"|"service","job_status": "active"|"complete"|"cancelled","material_request_status": "requested"|"ordered"|"delivered"|"declined","notification_kind": "roadblock_raised"|"roadblock_resolved"|"request_status"|"guide_submitted"|"guide_decided"|"guide_review_requested"|"guide_review_closed"|"proposal_signed"|"call_assigned"|"vault_device_added"|"proposal_reminder"|"rfi_answered"|"walk_assigned"|"action_item","permission": "people.manage"|"settings.edit"|"money.costs"|"money.labor"|"money.sell"|"purchasing.requests"|"purchasing.po"|"purchasing.receive","plan_pin_kind": "task"|"problem"|"photo"|"rfi"|"device","price_display": "lump_sum"|"by_section"|"itemised","rfi_impact": "yes"|"no"|"tbd","rfi_status": "draft"|"sent"|"answered","roadblock_kind": "problem"|"material","roadblock_status": "open"|"resolved","section_kind": "cameras"|"access_control"|"data_wap"|"intrusion_av_intercom"|"head_end"|"other","site_file_kind": "crew"|"office","task_priority": "low"|"normal"|"high"|"urgent","task_status": "todo"|"scheduled"|"in_progress"|"blocked"|"review"|"done","user_role": "office"|"tech"|"supervisor"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "cable_kind": ["cat_copper", "fiber", "composite_reader", "coax", "speaker", "other"],"check_scope": ["section", "estimate"],"check_severity": ["note", "warning"],"closeout_check": ["as_builts", "test_aim", "walkthrough"],"device_event_kind": ["serviced", "config_changed", "rma_sent", "rma_back", "replaced", "removed", "note"],"device_status": ["active", "replaced", "removed"],"device_style": ["dome", "bullet", "turret", "ptz", "fisheye", "multisensor", "lpr", "box", "reader_standard", "reader_keypad"],"device_type": ["camera", "card_reader", "electric_strike", "maglock", "lock_power_supply", "rex", "door_contact", "access_controller", "fire_alarm_interface", "wap", "data_drop", "cable", "poe_switch", "poe_injector", "camera_power_supply", "nvr", "nvr_licence", "hard_drive", "patch_panel", "ups", "cable_support", "conduit", "firestop", "display", "mount", "intrusion_panel", "keypad", "motion_pir", "glass_break", "siren", "intercom", "gate_operator", "speaker", "amplifier", "media_converter", "enclosure", "programming_labour", "other"],"estimate_status": ["draft", "sent", "viewed", "accepted", "declined", "expired"],"field_source": ["roadblock", "note", "report", "comment", "task_photo"],"guide_category": ["cameras", "access_control", "cabling", "intrusion", "audio_av", "networking", "safety", "company"],"guide_file_kind": ["photo", "attachment"],"guide_review_reason": ["out_of_date", "step_wrong", "missing_step", "unsafe", "other"],"guide_review_status": ["open", "updated", "no_change"],"guide_revision_status": ["draft", "submitted", "sent_back", "declined", "published", "superseded"],"item_measure": ["count", "length"],"job_file_kind": ["print", "office", "photo"],"job_kind": ["install", "service"],"job_status": ["active", "complete", "cancelled"],"material_request_status": ["requested", "ordered", "delivered", "declined"],"notification_kind": ["roadblock_raised", "roadblock_resolved", "request_status", "guide_submitted", "guide_decided", "guide_review_requested", "guide_review_closed", "proposal_signed", "call_assigned", "vault_device_added", "proposal_reminder", "rfi_answered", "walk_assigned", "action_item"],"permission": ["people.manage", "settings.edit", "money.costs", "money.labor", "money.sell", "purchasing.requests", "purchasing.po", "purchasing.receive"],"plan_pin_kind": ["task", "problem", "photo", "rfi", "device"],"price_display": ["lump_sum", "by_section", "itemised"],"rfi_impact": ["yes", "no", "tbd"],"rfi_status": ["draft", "sent", "answered"],"roadblock_kind": ["problem", "material"],"roadblock_status": ["open", "resolved"],"section_kind": ["cameras", "access_control", "data_wap", "intrusion_av_intercom", "head_end", "other"],"site_file_kind": ["crew", "office"],"task_priority": ["low", "normal", "high", "urgent"],"task_status": ["todo", "scheduled", "in_progress", "blocked", "review", "done"],"user_role": ["office", "tech", "supervisor"]
          }
        }
} as const
