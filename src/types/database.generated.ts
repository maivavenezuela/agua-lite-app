export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      al_attachments: {
        Row: {
          bucket: string
          created_at: string
          entity_id: string
          entity_table: string
          id: string
          object_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          bucket?: string
          created_at?: string
          entity_id: string
          entity_table: string
          id?: string
          object_path: string
          uploaded_by?: string | null
        }
        Update: {
          bucket?: string
          created_at?: string
          entity_id?: string
          entity_table?: string
          id?: string
          object_path?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      al_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string | null
          entity_table: string
          id: number
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table: string
          id?: never
          reason?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table?: string
          id?: never
          reason?: string | null
        }
        Relationships: []
      }
      al_cash_movements: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          direction: string
          id: string
          idempotency_key: string | null
          method: string
          movement_type: string
          notes: string | null
          reference_id: string | null
          reference_type: string | null
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          direction: string
          id?: string
          idempotency_key?: string | null
          method: string
          movement_type: string
          notes?: string | null
          reference_id?: string | null
          reference_type?: string | null
          truck_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          idempotency_key?: string | null
          method?: string
          movement_type?: string
          notes?: string | null
          reference_id?: string | null
          reference_type?: string | null
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_cash_movements_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_closing_container_counts: {
        Row: {
          closing_id: string
          container_type_id: string
          damaged_returned: number
          empty_collected: number
          empty_returned: number
          full_returned: number
          id: string
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          container_type_id: string
          damaged_returned?: number
          empty_collected?: number
          empty_returned?: number
          full_returned?: number
          id?: string
        }
        Update: {
          closing_id?: string
          container_type_id?: string
          damaged_returned?: number
          empty_collected?: number
          empty_returned?: number
          full_returned?: number
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_closing_container_counts_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "al_truck_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_closing_container_counts_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_closing_container_counts_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
        ]
      }
      al_container_movements: {
        Row: {
          container_type_id: string
          created_at: string
          created_by: string | null
          customer_id: string | null
          from_location_id: string | null
          from_state: string | null
          id: string
          movement_type: string
          notes: string | null
          quantity: number
          reference_id: string | null
          reference_type: string | null
          to_location_id: string | null
          to_state: string | null
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          container_type_id: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          from_location_id?: string | null
          from_state?: string | null
          id?: string
          movement_type: string
          notes?: string | null
          quantity: number
          reference_id?: string | null
          reference_type?: string | null
          to_location_id?: string | null
          to_state?: string | null
          truck_id?: string | null
        }
        Update: {
          container_type_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          from_location_id?: string | null
          from_state?: string | null
          id?: string
          movement_type?: string
          notes?: string | null
          quantity?: number
          reference_id?: string | null
          reference_type?: string | null
          to_location_id?: string | null
          to_state?: string | null
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_container_movements_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_container_movements_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_container_movements_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_container_movements_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_container_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_container_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_container_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_container_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_container_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_container_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_container_movements_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_container_types: {
        Row: {
          active: boolean
          capacity_liters: number | null
          code: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          capacity_liters?: number | null
          code: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          capacity_liters?: number | null
          code?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      al_customer_addresses: {
        Row: {
          active: boolean
          address: string
          commune: string | null
          created_at: string
          customer_id: string
          id: string
          is_primary: boolean
          latitude: number | null
          longitude: number | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address: string
          commune?: string | null
          created_at?: string
          customer_id: string
          id?: string
          is_primary?: boolean
          latitude?: number | null
          longitude?: number | null
          reference?: string | null
        }
        Update: {
          active?: boolean
          address?: string
          commune?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          is_primary?: boolean
          latitude?: number | null
          longitude?: number | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_customer_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_customer_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      al_customer_charges: {
        Row: {
          amount: number
          charged_at: string
          created_by: string | null
          customer_id: string
          delivery_id: string | null
          description: string
          id: string
          order_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          charged_at?: string
          created_by?: string | null
          customer_id: string
          delivery_id?: string | null
          description: string
          id?: string
          order_id?: string | null
        }
        Update: {
          amount?: number
          charged_at?: string
          created_by?: string | null
          customer_id?: string
          delivery_id?: string | null
          description?: string
          id?: string
          order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_customer_charges_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_customer_charges_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_customer_charges_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "al_deliveries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_customer_charges_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "al_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      al_customer_container_loans: {
        Row: {
          container_type_id: string
          created_by: string | null
          customer_id: string
          due_at: string | null
          id: string
          issued_at: string
          modality: string
          notes: string | null
          quantity: number
          returned_quantity: number
          status: string
        }
        ComputedFields: never
        Insert: {
          container_type_id: string
          created_by?: string | null
          customer_id: string
          due_at?: string | null
          id?: string
          issued_at?: string
          modality: string
          notes?: string | null
          quantity: number
          returned_quantity?: number
          status?: string
        }
        Update: {
          container_type_id?: string
          created_by?: string | null
          customer_id?: string
          due_at?: string | null
          id?: string
          issued_at?: string
          modality?: string
          notes?: string | null
          quantity?: number
          returned_quantity?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_customer_container_loans_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_customer_container_loans_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_customer_container_loans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_customer_container_loans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      al_customer_payments: {
        Row: {
          amount: number
          customer_id: string
          id: string
          idempotency_key: string | null
          method: string
          notes: string | null
          received_at: string
          received_by: string | null
          reference: string | null
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          customer_id: string
          id?: string
          idempotency_key?: string | null
          method: string
          notes?: string | null
          received_at?: string
          received_by?: string | null
          reference?: string | null
          truck_id?: string | null
        }
        Update: {
          amount?: number
          customer_id?: string
          id?: string
          idempotency_key?: string | null
          method?: string
          notes?: string | null
          received_at?: string
          received_by?: string | null
          reference?: string | null
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_customer_payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_customer_payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_customer_payments_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_customers: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          customer_type: string
          id: string
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          zone_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          customer_type?: string
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          zone_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          customer_type?: string
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_customers_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "al_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      al_deliveries: {
        Row: {
          created_by: string | null
          customer_id: string
          delivered_at: string
          id: string
          idempotency_key: string | null
          notes: string | null
          order_id: string
          reason: string | null
          route_id: string | null
          status: string
          truck_id: string
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          customer_id: string
          delivered_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          order_id: string
          reason?: string | null
          route_id?: string | null
          status: string
          truck_id: string
        }
        Update: {
          created_by?: string | null
          customer_id?: string
          delivered_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          order_id?: string
          reason?: string | null
          route_id?: string | null
          status?: string
          truck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_deliveries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_deliveries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "al_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_deliveries_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "al_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_deliveries_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_delivery_containers: {
        Row: {
          container_type_id: string
          damaged_collected: number
          damaged_delivered: number
          delivery_id: string
          empty_collected: number
          full_delivered: number
          id: string
        }
        ComputedFields: never
        Insert: {
          container_type_id: string
          damaged_collected?: number
          damaged_delivered?: number
          delivery_id: string
          empty_collected?: number
          full_delivered?: number
          id?: string
        }
        Update: {
          container_type_id?: string
          damaged_collected?: number
          damaged_delivered?: number
          delivery_id?: string
          empty_collected?: number
          full_delivered?: number
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_delivery_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_delivery_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_delivery_containers_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "al_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      al_delivery_items: {
        Row: {
          delivery_id: string
          id: string
          order_item_id: string | null
          product_id: string
          quantity_delivered: number
          quantity_failed: number
        }
        ComputedFields: never
        Insert: {
          delivery_id: string
          id?: string
          order_item_id?: string | null
          product_id: string
          quantity_delivered?: number
          quantity_failed?: number
        }
        Update: {
          delivery_id?: string
          id?: string
          order_item_id?: string | null
          product_id?: string
          quantity_delivered?: number
          quantity_failed?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_delivery_items_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "al_deliveries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_delivery_items_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "al_order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_delivery_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_delivery_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
        ]
      }
      al_expense_categories: {
        Row: {
          active: boolean
          code: string
          expense_class: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          expense_class?: string
          id?: string
          name: string
        }
        Update: {
          active?: boolean
          code?: string
          expense_class?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      al_expenses: {
        Row: {
          amount: number
          category_id: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          id: string
          idempotency_key: string | null
          paid: boolean
          payment_method: string | null
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          category_id: string
          created_at?: string
          created_by?: string | null
          description: string
          expense_date?: string
          id?: string
          idempotency_key?: string | null
          paid?: boolean
          payment_method?: string | null
          truck_id?: string | null
        }
        Update: {
          amount?: number
          category_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          idempotency_key?: string | null
          paid?: boolean
          payment_method?: string | null
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "al_expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_expenses_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_inventory_locations: {
        Row: {
          active: boolean
          code: string
          created_at: string
          id: string
          location_type: string
          name: string
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          id?: string
          location_type: string
          name: string
          truck_id?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          id?: string
          location_type?: string
          name?: string
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_inventory_locations_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: true
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_obligation_installments: {
        Row: {
          amount: number
          due_date: string
          id: string
          installment_number: number
          obligation_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          due_date: string
          id?: string
          installment_number: number
          obligation_id: string
          status?: string
        }
        Update: {
          amount?: number
          due_date?: string
          id?: string
          installment_number?: number
          obligation_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_obligation_installments_obligation_id_fkey"
            columns: ["obligation_id"]
            isOneToOne: false
            referencedRelation: "al_obligations"
            referencedColumns: ["id"]
          },
        ]
      }
      al_obligation_payments: {
        Row: {
          amount: number
          created_by: string | null
          id: string
          installment_id: string
          method: string
          paid_at: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_by?: string | null
          id?: string
          installment_id: string
          method: string
          paid_at?: string
          reference?: string | null
        }
        Update: {
          amount?: number
          created_by?: string | null
          id?: string
          installment_id?: string
          method?: string
          paid_at?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_obligation_payments_installment_id_fkey"
            columns: ["installment_id"]
            isOneToOne: false
            referencedRelation: "al_obligation_installments"
            referencedColumns: ["id"]
          },
        ]
      }
      al_obligations: {
        Row: {
          active: boolean
          created_at: string
          creditor_name: string | null
          description: string
          end_date: string | null
          id: string
          obligation_type: string
          original_amount: number | null
          periodicity: string | null
          start_date: string | null
          truck_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          creditor_name?: string | null
          description: string
          end_date?: string | null
          id?: string
          obligation_type: string
          original_amount?: number | null
          periodicity?: string | null
          start_date?: string | null
          truck_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          creditor_name?: string | null
          description?: string
          end_date?: string | null
          id?: string
          obligation_type?: string
          original_amount?: number | null
          periodicity?: string | null
          start_date?: string | null
          truck_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_obligations_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_order_events: {
        Row: {
          created_at: string
          created_by: string | null
          from_status: string | null
          id: string
          order_id: string
          reason: string | null
          to_status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          from_status?: string | null
          id?: string
          order_id: string
          reason?: string | null
          to_status: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_status?: string | null
          id?: string
          order_id?: string
          reason?: string | null
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "al_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      al_order_items: {
        Row: {
          created_at: string
          discount: number
          id: string
          line_total: number
          order_id: string
          product_id: string
          quantity: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount?: number
          id?: string
          line_total: number
          order_id: string
          product_id: string
          quantity: number
          unit_price: number
        }
        Update: {
          created_at?: string
          discount?: number
          id?: string
          line_total?: number
          order_id?: string
          product_id?: string
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "al_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
        ]
      }
      al_orders: {
        Row: {
          address_id: string | null
          channel: string
          created_at: string
          created_by: string | null
          customer_id: string
          discount: number
          id: string
          idempotency_key: string | null
          notes: string | null
          order_number: number
          requested_for: string | null
          status: string
          subtotal: number
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_id?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id: string
          discount?: number
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          order_number?: never
          requested_for?: string | null
          status?: string
          subtotal?: number
          total?: number
          updated_at?: string
        }
        Update: {
          address_id?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string
          discount?: number
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          order_number?: never
          requested_for?: string | null
          status?: string
          subtotal?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_orders_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "al_customer_addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "al_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "al_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      al_payment_allocations: {
        Row: {
          amount: number
          charge_id: string
          id: string
          payment_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          charge_id: string
          id?: string
          payment_id: string
        }
        Update: {
          amount?: number
          charge_id?: string
          id?: string
          payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_payment_allocations_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "al_customer_charges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_payment_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "al_customer_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      al_price_lists: {
        Row: {
          active: boolean
          created_at: string
          customer_type: string
          id: string
          name: string
          priority: number
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          customer_type: string
          id?: string
          name: string
          priority?: number
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          customer_type?: string
          id?: string
          name?: string
          priority?: number
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: []
      }
      al_price_rules: {
        Row: {
          created_at: string
          id: string
          max_quantity: number | null
          min_quantity: number
          price_list_id: string
          product_id: string
          unit_price: number
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          max_quantity?: number | null
          min_quantity?: number
          price_list_id: string
          product_id: string
          unit_price: number
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          max_quantity?: number | null
          min_quantity?: number
          price_list_id?: string
          product_id?: string
          unit_price?: number
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_price_rules_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "al_price_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_price_rules_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_price_rules_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
        ]
      }
      al_product_categories: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      al_products: {
        Row: {
          active: boolean
          category_id: string | null
          created_at: string
          id: string
          name: string
          returnable_container: boolean
          sku: string | null
          tracks_stock: boolean
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category_id?: string | null
          created_at?: string
          id?: string
          name: string
          returnable_container?: boolean
          sku?: string | null
          tracks_stock?: boolean
          unit?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          category_id?: string | null
          created_at?: string
          id?: string
          name?: string
          returnable_container?: boolean
          sku?: string | null
          tracks_stock?: boolean
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "al_product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      al_purchase_items: {
        Row: {
          id: string
          line_total: number
          product_id: string
          purchase_id: string
          quantity: number
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          line_total: number
          product_id: string
          purchase_id: string
          quantity: number
          unit_cost: number
        }
        Update: {
          id?: string
          line_total?: number
          product_id?: string
          purchase_id?: string
          quantity?: number
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "al_purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "al_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      al_purchases: {
        Row: {
          created_by: string | null
          due_at: string | null
          id: string
          notes: string | null
          purchased_at: string
          status: string
          supplier_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          due_at?: string | null
          id?: string
          notes?: string | null
          purchased_at?: string
          status?: string
          supplier_id: string
          total?: number
        }
        Update: {
          created_by?: string | null
          due_at?: string | null
          id?: string
          notes?: string | null
          purchased_at?: string
          status?: string
          supplier_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "al_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      al_route_orders: {
        Row: {
          assigned_at: string
          order_id: string
          route_id: string
          stop_order: number
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          order_id: string
          route_id: string
          stop_order?: number
        }
        Update: {
          assigned_at?: string
          order_id?: string
          route_id?: string
          stop_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_route_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "al_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_route_orders_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "al_routes"
            referencedColumns: ["id"]
          },
        ]
      }
      al_routes: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          driver_id: string | null
          helper_id: string | null
          id: string
          notes: string | null
          route_date: string
          started_at: string | null
          status: string
          truck_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          driver_id?: string | null
          helper_id?: string | null
          id?: string
          notes?: string | null
          route_date?: string
          started_at?: string | null
          status?: string
          truck_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          driver_id?: string | null
          helper_id?: string | null
          id?: string
          notes?: string | null
          route_date?: string
          started_at?: string | null
          status?: string
          truck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_routes_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_stock_movements: {
        Row: {
          created_at: string
          created_by: string | null
          from_location_id: string | null
          id: string
          movement_type: string
          notes: string | null
          product_id: string
          quantity: number
          reference_id: string | null
          reference_type: string | null
          to_location_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          from_location_id?: string | null
          id?: string
          movement_type: string
          notes?: string | null
          product_id: string
          quantity: number
          reference_id?: string | null
          reference_type?: string | null
          to_location_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_location_id?: string | null
          id?: string
          movement_type?: string
          notes?: string | null
          product_id?: string
          quantity?: number
          reference_id?: string | null
          reference_type?: string | null
          to_location_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "al_stock_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_stock_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_stock_movements_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "al_stock_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "al_stock_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_inventory_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_stock_movements_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["location_id"]
          },
        ]
      }
      al_supplier_payment_allocations: {
        Row: {
          amount: number
          id: string
          purchase_id: string
          supplier_payment_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id?: string
          purchase_id: string
          supplier_payment_id: string
        }
        Update: {
          amount?: number
          id?: string
          purchase_id?: string
          supplier_payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_supplier_payment_allocations_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "al_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_supplier_payment_allocations_supplier_payment_id_fkey"
            columns: ["supplier_payment_id"]
            isOneToOne: false
            referencedRelation: "al_supplier_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      al_supplier_payments: {
        Row: {
          amount: number
          created_by: string | null
          id: string
          idempotency_key: string | null
          method: string
          paid_at: string
          reference: string | null
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_by?: string | null
          id?: string
          idempotency_key?: string | null
          method: string
          paid_at?: string
          reference?: string | null
          supplier_id: string
        }
        Update: {
          amount?: number
          created_by?: string | null
          id?: string
          idempotency_key?: string | null
          method?: string
          paid_at?: string
          reference?: string | null
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "al_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      al_suppliers: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          notes: string | null
          phone: string | null
          tax_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          tax_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          tax_id?: string | null
        }
        Relationships: []
      }
      al_truck_assignments: {
        Row: {
          assignment_role: string
          created_by: string | null
          ends_at: string | null
          id: string
          starts_at: string
          truck_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_role?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          starts_at?: string
          truck_id: string
          user_id: string
        }
        Update: {
          assignment_role?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          starts_at?: string
          truck_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_assignments_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_closings: {
        Row: {
          approved_at: string | null
          cash_difference: number | null
          closing_date: string
          created_at: string
          declared_cash: number
          expected_cash: number
          id: string
          notes: string | null
          prepared_by: string | null
          reviewed_by: string | null
          route_id: string | null
          status: string
          truck_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          cash_difference?: never
          closing_date: string
          created_at?: string
          declared_cash?: number
          expected_cash?: number
          id?: string
          notes?: string | null
          prepared_by?: string | null
          reviewed_by?: string | null
          route_id?: string | null
          status?: string
          truck_id: string
        }
        Update: {
          approved_at?: string | null
          cash_difference?: never
          closing_date?: string
          created_at?: string
          declared_cash?: number
          expected_cash?: number
          id?: string
          notes?: string | null
          prepared_by?: string | null
          reviewed_by?: string | null
          route_id?: string | null
          status?: string
          truck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_closings_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "al_routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_closings_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_load_containers: {
        Row: {
          container_type_id: string
          id: string
          load_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          container_type_id: string
          id?: string
          load_id: string
          quantity: number
        }
        Update: {
          container_type_id?: string
          id?: string
          load_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_load_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_truck_load_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_load_containers_load_id_fkey"
            columns: ["load_id"]
            isOneToOne: false
            referencedRelation: "al_truck_loads"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_load_items: {
        Row: {
          id: string
          load_id: string
          product_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          load_id: string
          product_id: string
          quantity: number
        }
        Update: {
          id?: string
          load_id?: string
          product_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_load_items_load_id_fkey"
            columns: ["load_id"]
            isOneToOne: false
            referencedRelation: "al_truck_loads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_load_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_load_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
        ]
      }
      al_truck_loads: {
        Row: {
          id: string
          idempotency_key: string | null
          loaded_at: string
          loaded_by: string | null
          notes: string | null
          status: string
          truck_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          idempotency_key?: string | null
          loaded_at?: string
          loaded_by?: string | null
          notes?: string | null
          status?: string
          truck_id: string
        }
        Update: {
          id?: string
          idempotency_key?: string | null
          loaded_at?: string
          loaded_by?: string | null
          notes?: string | null
          status?: string
          truck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_loads_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_return_containers: {
        Row: {
          container_state: string
          container_type_id: string
          id: string
          quantity: number
          return_id: string
        }
        ComputedFields: never
        Insert: {
          container_state: string
          container_type_id: string
          id?: string
          quantity: number
          return_id: string
        }
        Update: {
          container_state?: string
          container_type_id?: string
          id?: string
          quantity?: number
          return_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_return_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_balances"
            referencedColumns: ["container_type_id"]
          },
          {
            foreignKeyName: "al_truck_return_containers_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "al_container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_return_containers_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "al_truck_returns"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_return_items: {
        Row: {
          id: string
          product_id: string
          quantity: number
          return_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          product_id: string
          quantity: number
          return_id: string
        }
        Update: {
          id?: string
          product_id?: string
          quantity?: number
          return_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_return_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "al_truck_return_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "al_stock_balances"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "al_truck_return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "al_truck_returns"
            referencedColumns: ["id"]
          },
        ]
      }
      al_truck_returns: {
        Row: {
          id: string
          idempotency_key: string | null
          notes: string | null
          received_by: string | null
          returned_at: string
          truck_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          received_by?: string | null
          returned_at?: string
          truck_id: string
        }
        Update: {
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          received_by?: string | null
          returned_at?: string
          truck_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "al_truck_returns_truck_id_fkey"
            columns: ["truck_id"]
            isOneToOne: false
            referencedRelation: "al_trucks"
            referencedColumns: ["id"]
          },
        ]
      }
      al_trucks: {
        Row: {
          code: string
          created_at: string
          id: string
          label: string
          notes: string | null
          operational: boolean
          plate: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          label: string
          notes?: string | null
          operational?: boolean
          plate?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          label?: string
          notes?: string | null
          operational?: boolean
          plate?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      al_user_roles: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          role_code: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          role_code: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          role_code?: string
          user_id?: string
        }
        Relationships: []
      }
      al_zones: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      camiones: {
        Row: {
          danados_en_camion: number
          estado: string
          id: string
          llenos_cargados: number
          nombre: string
          repartidor_id: string | null
          repartidor_nombre: string
          vacios_en_camion: number
        }
        ComputedFields: never
        Insert: {
          danados_en_camion?: number
          estado?: string
          id?: string
          llenos_cargados?: number
          nombre: string
          repartidor_id?: string | null
          repartidor_nombre?: string
          vacios_en_camion?: number
        }
        Update: {
          danados_en_camion?: number
          estado?: string
          id?: string
          llenos_cargados?: number
          nombre?: string
          repartidor_id?: string | null
          repartidor_nombre?: string
          vacios_en_camion?: number
        }
        Relationships: [
          {
            foreignKeyName: "camiones_repartidor_id_fkey"
            columns: ["repartidor_id"]
            isOneToOne: false
            referencedRelation: "perfiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cargas_camion: {
        Row: {
          camion_id: string
          created_by: string | null
          fecha: string
          id: string
          llenos_cargados: number
        }
        ComputedFields: never
        Insert: {
          camion_id: string
          created_by?: string | null
          fecha?: string
          id?: string
          llenos_cargados: number
        }
        Update: {
          camion_id?: string
          created_by?: string | null
          fecha?: string
          id?: string
          llenos_cargados?: number
        }
        Relationships: [
          {
            foreignKeyName: "cargas_camion_camion_id_fkey"
            columns: ["camion_id"]
            isOneToOne: false
            referencedRelation: "camiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cargas_camion_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "perfiles"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          created_at: string
          direccion: string
          envases_prestados: number
          id: string
          lat: number | null
          lng: number | null
          nombre: string
          notas: string | null
          saldo_pendiente: number
          telefono: string
          zona: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          direccion: string
          envases_prestados?: number
          id?: string
          lat?: number | null
          lng?: number | null
          nombre: string
          notas?: string | null
          saldo_pendiente?: number
          telefono: string
          zona?: string | null
        }
        Update: {
          created_at?: string
          direccion?: string
          envases_prestados?: number
          id?: string
          lat?: number | null
          lng?: number | null
          nombre?: string
          notas?: string | null
          saldo_pendiente?: number
          telefono?: string
          zona?: string | null
        }
        Relationships: []
      }
      inventario_bodega: {
        Row: {
          botellones_danados: number
          botellones_llenos: number
          botellones_vacios: number
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          botellones_danados?: number
          botellones_llenos?: number
          botellones_vacios?: number
          id?: string
          updated_at?: string
        }
        Update: {
          botellones_danados?: number
          botellones_llenos?: number
          botellones_vacios?: number
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      movimientos_caja: {
        Row: {
          camion_id: string | null
          created_by: string | null
          fecha: string
          id: string
          metodo_pago: string | null
          monto: number
          nota: string | null
          pedido_id: string | null
          tipo: string
        }
        ComputedFields: never
        Insert: {
          camion_id?: string | null
          created_by?: string | null
          fecha?: string
          id?: string
          metodo_pago?: string | null
          monto: number
          nota?: string | null
          pedido_id?: string | null
          tipo: string
        }
        Update: {
          camion_id?: string | null
          created_by?: string | null
          fecha?: string
          id?: string
          metodo_pago?: string | null
          monto?: number
          nota?: string | null
          pedido_id?: string | null
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "movimientos_caja_camion_id_fkey"
            columns: ["camion_id"]
            isOneToOne: false
            referencedRelation: "camiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimientos_caja_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "perfiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimientos_caja_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos: {
        Row: {
          camion_id: string | null
          cliente_id: string
          created_at: string
          estado: string
          fecha_entrega: string | null
          id: string
          items: NonNullable<Json>
          llenos_danados: number
          llenos_entregados: number
          monto_fiado: number
          monto_pagado: number
          total: number
          vacios_recogidos: number
        }
        ComputedFields: never
        Insert: {
          camion_id?: string | null
          cliente_id: string
          created_at?: string
          estado?: string
          fecha_entrega?: string | null
          id?: string
          items?: NonNullable<Json>
          llenos_danados?: number
          llenos_entregados?: number
          monto_fiado?: number
          monto_pagado?: number
          total?: number
          vacios_recogidos?: number
        }
        Update: {
          camion_id?: string | null
          cliente_id?: string
          created_at?: string
          estado?: string
          fecha_entrega?: string | null
          id?: string
          items?: NonNullable<Json>
          llenos_danados?: number
          llenos_entregados?: number
          monto_fiado?: number
          monto_pagado?: number
          total?: number
          vacios_recogidos?: number
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_camion_id_fkey"
            columns: ["camion_id"]
            isOneToOne: false
            referencedRelation: "camiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      perfiles: {
        Row: {
          created_at: string
          id: string
          nombre: string
          rol: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          nombre?: string
          rol?: string
        }
        Update: {
          created_at?: string
          id?: string
          nombre?: string
          rol?: string
        }
        Relationships: []
      }
      productos: {
        Row: {
          activo: boolean
          id: string
          nombre: string
          precio: number
          requiere_envase: boolean
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          id?: string
          nombre: string
          precio?: number
          requiere_envase?: boolean
        }
        Update: {
          activo?: boolean
          id?: string
          nombre?: string
          precio?: number
          requiere_envase?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      al_container_balances: {
        Row: {
          container_code: string | null
          container_name: string | null
          container_state: string | null
          container_type_id: string | null
          location_code: string | null
          location_id: string | null
          location_name: string | null
          quantity: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      al_customer_balances: {
        Row: {
          balance: number | null
          customer_id: string | null
          name: string | null
          total_charged: number | null
          total_paid: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      al_stock_balances: {
        Row: {
          location_code: string | null
          location_id: string | null
          location_name: string | null
          product_id: string | null
          product_name: string | null
          quantity: number | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      al_claim_initial_admin: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      al_create_order: {
        Args: {
          p_address_id?: string
          p_channel?: string
          p_customer_id: string
          p_idempotency_key?: string
          p_items: Json
          p_notes?: string
          p_requested_for?: string
        }
        Returns: Json
      }
      al_create_route: {
        Args: {
          p_driver_id: string
          p_helper_id?: string
          p_notes?: string
          p_order_ids: string[]
          p_route_date: string
          p_truck_id: string
        }
        Returns: string
      }
      al_get_price: {
        Args: {
          p_customer_type: string
          p_for_date?: string
          p_product_id: string
          p_quantity: number
        }
        Returns: number
      }
      al_receive_truck_return: {
        Args: {
          p_containers?: Json
          p_idempotency_key?: string
          p_notes?: string
          p_products?: Json
          p_truck_id: string
        }
        Returns: Json
      }
      al_record_customer_payment: {
        Args: {
          p_amount: number
          p_customer_id: string
          p_idempotency_key?: string
          p_method: string
          p_notes?: string
          p_reference?: string
          p_truck_id?: string
        }
        Returns: Json
      }
      al_record_expense: {
        Args: {
          p_amount: number
          p_category_id: string
          p_description: string
          p_expense_date?: string
          p_idempotency_key?: string
          p_paid?: boolean
          p_payment_method?: string
          p_truck_id?: string
        }
        Returns: string
      }
      al_register_delivery: {
        Args: {
          p_containers?: Json
          p_idempotency_key?: string
          p_items: Json
          p_notes?: string
          p_order_id: string
          p_payments?: Json
          p_truck_id: string
        }
        Returns: Json
      }
      al_register_truck_load: {
        Args: {
          p_full_containers?: Json
          p_idempotency_key?: string
          p_notes?: string
          p_products: Json
          p_truck_id: string
        }
        Returns: Json
      }
      al_set_opening_inventory: {
        Args: { p_containers?: Json; p_products?: Json }
        Returns: Json
      }
      cargar_camion: {
        Args: { p_camion_id: string; p_cantidad: number }
        Returns: Json
      }
      registrar_entrega: {
        Args: {
          p_cobro_deuda_anterior?: number
          p_llenos_danados: number
          p_llenos_entregados: number
          p_metodo_pago: string
          p_monto_recibido: number
          p_pedido_id: string
          p_vacios_recogidos: number
        }
        Returns: Json
      }
      registrar_gasto: {
        Args: {
          p_camion_id: string
          p_metodo_pago: string
          p_monto: number
          p_nota?: string
        }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
