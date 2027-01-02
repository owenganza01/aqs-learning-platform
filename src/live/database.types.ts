// GENERATED FILE. Do not edit by hand.
// Source: supabase/migrations, read from a throwaway sandbox by scripts/db-sandbox/generate-types.sh.
// Regenerate after every migration; owned by Owen (agreement A-12, A-13). Types describe shapes only:
// they prove nothing about permissions or behaviour, which pgTAP tests check.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {
      certificate_templates: {
        Row: {
          id: string
          org_id: string
          name: string
          kind: string
          file_path: string
          file_size_bytes: number
          page_width: number
          page_height: number
          placements: Json
          date_locale: string
          is_active: boolean
          created_by: string
          created_at: string
          updated_by: string
          updated_at: string
        }
        Insert: {
          id?: string
          org_id?: string
          name?: string
          kind?: string
          file_path?: string
          file_size_bytes?: number
          page_width?: number
          page_height?: number
          placements?: Json
          date_locale?: string
          is_active?: boolean
          created_by?: string
          created_at?: string
          updated_by?: string
          updated_at?: string
        }
        Update: {
          id?: string
          org_id?: string
          name?: string
          kind?: string
          file_path?: string
          file_size_bytes?: number
          page_width?: number
          page_height?: number
          placements?: Json
          date_locale?: string
          is_active?: boolean
          created_by?: string
          created_at?: string
          updated_by?: string
          updated_at?: string
        }
        Relationships: []
      }
      certificates: {
        Row: {
          id: string
          code: string
          enrollment_id: string
          user_id: string
          course_id: string
          org_id: string
          template_id: string
          template_kind: string
          template_path: string
          page_width: number
          page_height: number
          placements: Json
          date_locale: string
          participant_name: string
          course_title: string
          organization_name: string
          completed_at: string
          status: string
          file_path: string | null
          attempts: number
          last_error: string | null
          next_attempt_at: string
          locked_until: string | null
          generated_at: string | null
          emailed_at: string | null
          email_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          code?: string
          enrollment_id?: string
          user_id?: string
          course_id?: string
          org_id?: string
          template_id?: string
          template_kind?: string
          template_path?: string
          page_width?: number
          page_height?: number
          placements?: Json
          date_locale?: string
          participant_name?: string
          course_title?: string
          organization_name?: string
          completed_at?: string
          status?: string
          file_path?: string | null
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          locked_until?: string | null
          generated_at?: string | null
          emailed_at?: string | null
          email_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          code?: string
          enrollment_id?: string
          user_id?: string
          course_id?: string
          org_id?: string
          template_id?: string
          template_kind?: string
          template_path?: string
          page_width?: number
          page_height?: number
          placements?: Json
          date_locale?: string
          participant_name?: string
          course_title?: string
          organization_name?: string
          completed_at?: string
          status?: string
          file_path?: string | null
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          locked_until?: string | null
          generated_at?: string | null
          emailed_at?: string | null
          email_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      course_modules: {
        Row: {
          id: string
          course_id: string
          position: number
          title: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          course_id?: string
          position?: number
          title?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          course_id?: string
          position?: number
          title?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      course_staff: {
        Row: {
          course_id: string
          user_id: string
          added_by: string
          added_at: string
        }
        Insert: {
          course_id?: string
          user_id?: string
          added_by?: string
          added_at?: string
        }
        Update: {
          course_id?: string
          user_id?: string
          added_by?: string
          added_at?: string
        }
        Relationships: []
      }
      courses: {
        Row: {
          id: string
          owner_type: Database['public']['Enums']['course_owner_type']
          org_id: string | null
          title: string
          slug: string
          summary: string
          thumbnail_path: string | null
          status: Database['public']['Enums']['course_status']
          visibility: Database['public']['Enums']['course_visibility']
          enrollment_policy: Database['public']['Enums']['enrollment_policy']
          org_is_active: boolean
          created_by: string
          created_at: string
          updated_at: string
          publication_requested_by: string | null
          publication_requested_at: string | null
          published_by: string | null
          published_at: string | null
          archived_by: string | null
          archived_at: string | null
          tagline: string | null
          category: string | null
          level: string | null
          duration_minutes: number | null
          outcomes: string[]
        }
        Insert: {
          id?: string
          owner_type?: Database['public']['Enums']['course_owner_type']
          org_id?: string | null
          title?: string
          slug?: string
          summary?: string
          thumbnail_path?: string | null
          status?: Database['public']['Enums']['course_status']
          visibility?: Database['public']['Enums']['course_visibility']
          enrollment_policy?: Database['public']['Enums']['enrollment_policy']
          org_is_active?: boolean
          created_by?: string
          created_at?: string
          updated_at?: string
          publication_requested_by?: string | null
          publication_requested_at?: string | null
          published_by?: string | null
          published_at?: string | null
          archived_by?: string | null
          archived_at?: string | null
          tagline?: string | null
          category?: string | null
          level?: string | null
          duration_minutes?: number | null
          outcomes?: string[]
        }
        Update: {
          id?: string
          owner_type?: Database['public']['Enums']['course_owner_type']
          org_id?: string | null
          title?: string
          slug?: string
          summary?: string
          thumbnail_path?: string | null
          status?: Database['public']['Enums']['course_status']
          visibility?: Database['public']['Enums']['course_visibility']
          enrollment_policy?: Database['public']['Enums']['enrollment_policy']
          org_is_active?: boolean
          created_by?: string
          created_at?: string
          updated_at?: string
          publication_requested_by?: string | null
          publication_requested_at?: string | null
          published_by?: string | null
          published_at?: string | null
          archived_by?: string | null
          archived_at?: string | null
          tagline?: string | null
          category?: string | null
          level?: string | null
          duration_minutes?: number | null
          outcomes?: string[]
        }
        Relationships: []
      }
      enrollments: {
        Row: {
          id: string
          course_id: string
          user_id: string
          org_id: string | null
          source: Database['public']['Enums']['enrollment_source']
          status: Database['public']['Enums']['enrollment_status']
          assigned_by: string | null
          due_at: string | null
          enrolled_at: string
          completed_at: string | null
        }
        Insert: {
          id?: string
          course_id?: string
          user_id?: string
          org_id?: string | null
          source?: Database['public']['Enums']['enrollment_source']
          status?: Database['public']['Enums']['enrollment_status']
          assigned_by?: string | null
          due_at?: string | null
          enrolled_at?: string
          completed_at?: string | null
        }
        Update: {
          id?: string
          course_id?: string
          user_id?: string
          org_id?: string | null
          source?: Database['public']['Enums']['enrollment_source']
          status?: Database['public']['Enums']['enrollment_status']
          assigned_by?: string | null
          due_at?: string | null
          enrolled_at?: string
          completed_at?: string | null
        }
        Relationships: []
      }
      invitations: {
        Row: {
          id: string
          org_id: string
          email: string
          role: Database['public']['Enums']['org_role']
          token_hash: string
          status: Database['public']['Enums']['invitation_status']
          invited_by: string
          created_at: string
          expires_at: string
          accepted_by: string | null
          accepted_at: string | null
          revoked_by: string | null
          revoked_at: string | null
        }
        Insert: {
          id?: string
          org_id?: string
          email?: string
          role?: Database['public']['Enums']['org_role']
          token_hash?: string
          status?: Database['public']['Enums']['invitation_status']
          invited_by?: string
          created_at?: string
          expires_at?: string
          accepted_by?: string | null
          accepted_at?: string | null
          revoked_by?: string | null
          revoked_at?: string | null
        }
        Update: {
          id?: string
          org_id?: string
          email?: string
          role?: Database['public']['Enums']['org_role']
          token_hash?: string
          status?: Database['public']['Enums']['invitation_status']
          invited_by?: string
          created_at?: string
          expires_at?: string
          accepted_by?: string | null
          accepted_at?: string | null
          revoked_by?: string | null
          revoked_at?: string | null
        }
        Relationships: []
      }
      lesson_caption_tracks: {
        Row: {
          lesson_id: string
          course_id: string
          caption_path: string
          language: string
          uploaded_by: string
          uploaded_at: string
          confirmed_by: string | null
          confirmed_at: string | null
          confirmation_note: string | null
          confirmed_video_path: string | null
          confirmed_caption_path: string | null
        }
        Insert: {
          lesson_id?: string
          course_id?: string
          caption_path?: string
          language?: string
          uploaded_by?: string
          uploaded_at?: string
          confirmed_by?: string | null
          confirmed_at?: string | null
          confirmation_note?: string | null
          confirmed_video_path?: string | null
          confirmed_caption_path?: string | null
        }
        Update: {
          lesson_id?: string
          course_id?: string
          caption_path?: string
          language?: string
          uploaded_by?: string
          uploaded_at?: string
          confirmed_by?: string | null
          confirmed_at?: string | null
          confirmation_note?: string | null
          confirmed_video_path?: string | null
          confirmed_caption_path?: string | null
        }
        Relationships: []
      }
      lesson_contents: {
        Row: {
          lesson_id: string
          course_id: string
          body: string
          updated_by: string
          updated_at: string
          video_path: string | null
          video_content_type: string | null
          video_size_bytes: number | null
          youtube_id: string | null
          youtube_attested_by: string | null
        }
        Insert: {
          lesson_id?: string
          course_id?: string
          body?: string
          updated_by?: string
          updated_at?: string
          video_path?: string | null
          video_content_type?: string | null
          video_size_bytes?: number | null
          youtube_id?: string | null
          youtube_attested_by?: string | null
        }
        Update: {
          lesson_id?: string
          course_id?: string
          body?: string
          updated_by?: string
          updated_at?: string
          video_path?: string | null
          video_content_type?: string | null
          video_size_bytes?: number | null
          youtube_id?: string | null
          youtube_attested_by?: string | null
        }
        Relationships: []
      }
      lesson_progress: {
        Row: {
          enrollment_id: string
          lesson_id: string
          course_id: string
          user_id: string
          completed_at: string
        }
        Insert: {
          enrollment_id?: string
          lesson_id?: string
          course_id?: string
          user_id?: string
          completed_at?: string
        }
        Update: {
          enrollment_id?: string
          lesson_id?: string
          course_id?: string
          user_id?: string
          completed_at?: string
        }
        Relationships: []
      }
      lesson_resources: {
        Row: {
          id: string
          lesson_id: string | null
          course_id: string
          storage_path: string
          file_name: string
          content_type: string
          size_bytes: number
          downloadable: boolean
          created_by: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          lesson_id?: string | null
          course_id?: string
          storage_path?: string
          file_name?: string
          content_type?: string
          size_bytes?: number
          downloadable?: boolean
          created_by?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          lesson_id?: string | null
          course_id?: string
          storage_path?: string
          file_name?: string
          content_type?: string
          size_bytes?: number
          downloadable?: boolean
          created_by?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      lessons: {
        Row: {
          id: string
          course_id: string
          module_id: string
          position: number
          title: string
          type: Database['public']['Enums']['lesson_type']
          is_preview: boolean
          preview_requested_by: string | null
          preview_requested_at: string | null
          preview_approved_by: string | null
          preview_approved_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          course_id?: string
          module_id?: string
          position?: number
          title?: string
          type?: Database['public']['Enums']['lesson_type']
          is_preview?: boolean
          preview_requested_by?: string | null
          preview_requested_at?: string | null
          preview_approved_by?: string | null
          preview_approved_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          course_id?: string
          module_id?: string
          position?: number
          title?: string
          type?: Database['public']['Enums']['lesson_type']
          is_preview?: boolean
          preview_requested_by?: string | null
          preview_requested_at?: string | null
          preview_approved_by?: string | null
          preview_approved_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      membership_roles: {
        Row: {
          membership_id: string
          role: Database['public']['Enums']['org_role']
          granted_by: string | null
          granted_at: string
        }
        Insert: {
          membership_id?: string
          role?: Database['public']['Enums']['org_role']
          granted_by?: string | null
          granted_at?: string
        }
        Update: {
          membership_id?: string
          role?: Database['public']['Enums']['org_role']
          granted_by?: string | null
          granted_at?: string
        }
        Relationships: []
      }
      organization_memberships: {
        Row: {
          id: string
          org_id: string
          user_id: string
          status: Database['public']['Enums']['membership_status']
          created_by: string | null
          created_at: string
          updated_at: string
          status_changed_at: string
        }
        Insert: {
          id?: string
          org_id?: string
          user_id?: string
          status?: Database['public']['Enums']['membership_status']
          created_by?: string | null
          created_at?: string
          updated_at?: string
          status_changed_at?: string
        }
        Update: {
          id?: string
          org_id?: string
          user_id?: string
          status?: Database['public']['Enums']['membership_status']
          created_by?: string | null
          created_at?: string
          updated_at?: string
          status_changed_at?: string
        }
        Relationships: []
      }
      organizations: {
        Row: {
          id: string
          name: string
          slug: string
          status: Database['public']['Enums']['organization_status']
          created_by: string
          created_at: string
          updated_at: string
          activated_at: string | null
          suspended_at: string | null
        }
        Insert: {
          id?: string
          name?: string
          slug?: string
          status?: Database['public']['Enums']['organization_status']
          created_by?: string
          created_at?: string
          updated_at?: string
          activated_at?: string | null
          suspended_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          slug?: string
          status?: Database['public']['Enums']['organization_status']
          created_by?: string
          created_at?: string
          updated_at?: string
          activated_at?: string | null
          suspended_at?: string | null
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          user_id: string
          granted_at: string
          granted_by_operator: string
          grant_reason: string
        }
        Insert: {
          user_id?: string
          granted_at?: string
          granted_by_operator?: string
          grant_reason?: string
        }
        Update: {
          user_id?: string
          granted_at?: string
          granted_by_operator?: string
          grant_reason?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          email: string
          full_name: string
          status: Database['public']['Enums']['account_status']
          created_at: string
          updated_at: string
          deactivated_at: string | null
        }
        Insert: {
          id?: string
          email?: string
          full_name?: string
          status?: Database['public']['Enums']['account_status']
          created_at?: string
          updated_at?: string
          deactivated_at?: string | null
        }
        Update: {
          id?: string
          email?: string
          full_name?: string
          status?: Database['public']['Enums']['account_status']
          created_at?: string
          updated_at?: string
          deactivated_at?: string | null
        }
        Relationships: []
      }
      quiz_attempt_answers: {
        Row: {
          attempt_id: string
          quiz_id: string
          question_id: string
          option_id: string
        }
        Insert: {
          attempt_id?: string
          quiz_id?: string
          question_id?: string
          option_id?: string
        }
        Update: {
          attempt_id?: string
          quiz_id?: string
          question_id?: string
          option_id?: string
        }
        Relationships: []
      }
      quiz_attempts: {
        Row: {
          id: string
          quiz_id: string
          course_id: string
          enrollment_id: string
          user_id: string
          attempt_number: number
          idempotency_key: string
          score: number
          passed: boolean
          submitted_at: string
        }
        Insert: {
          id?: string
          quiz_id?: string
          course_id?: string
          enrollment_id?: string
          user_id?: string
          attempt_number?: number
          idempotency_key?: string
          score?: number
          passed?: boolean
          submitted_at?: string
        }
        Update: {
          id?: string
          quiz_id?: string
          course_id?: string
          enrollment_id?: string
          user_id?: string
          attempt_number?: number
          idempotency_key?: string
          score?: number
          passed?: boolean
          submitted_at?: string
        }
        Relationships: []
      }
      quiz_option_keys: {
        Row: {
          option_id: string
          course_id: string
          is_correct: boolean
        }
        Insert: {
          option_id?: string
          course_id?: string
          is_correct?: boolean
        }
        Update: {
          option_id?: string
          course_id?: string
          is_correct?: boolean
        }
        Relationships: []
      }
      quiz_options: {
        Row: {
          id: string
          question_id: string
          quiz_id: string
          course_id: string
          position: number
          label: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          question_id?: string
          quiz_id?: string
          course_id?: string
          position?: number
          label?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          question_id?: string
          quiz_id?: string
          course_id?: string
          position?: number
          label?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      quiz_question_explanations: {
        Row: {
          question_id: string
          quiz_id: string
          course_id: string
          body: string
          updated_at: string
        }
        Insert: {
          question_id?: string
          quiz_id?: string
          course_id?: string
          body?: string
          updated_at?: string
        }
        Update: {
          question_id?: string
          quiz_id?: string
          course_id?: string
          body?: string
          updated_at?: string
        }
        Relationships: []
      }
      quiz_questions: {
        Row: {
          id: string
          quiz_id: string
          course_id: string
          position: number
          prompt: string
          type: Database['public']['Enums']['quiz_question_type']
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          quiz_id?: string
          course_id?: string
          position?: number
          prompt?: string
          type?: Database['public']['Enums']['quiz_question_type']
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          quiz_id?: string
          course_id?: string
          position?: number
          prompt?: string
          type?: Database['public']['Enums']['quiz_question_type']
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      quizzes: {
        Row: {
          id: string
          lesson_id: string
          course_id: string
          pass_mark: number
          max_attempts: number
          retake_after_pass: boolean
          reveal_policy: Database['public']['Enums']['quiz_reveal_policy']
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          lesson_id?: string
          course_id?: string
          pass_mark?: number
          max_attempts?: number
          retake_after_pass?: boolean
          reveal_policy?: Database['public']['Enums']['quiz_reveal_policy']
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          lesson_id?: string
          course_id?: string
          pass_mark?: number
          max_attempts?: number
          retake_after_pass?: boolean
          reveal_policy?: Database['public']['Enums']['quiz_reveal_policy']
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      video_submissions: {
        Row: {
          id: string
          course_id: string
          lesson_id: string
          version: number
          supersedes_id: string | null
          submitted_by: string | null
          submitted_at: string | null
          object_path: string
          content_type: string
          size_bytes: number
          file_name: string
          spoken_language: string
          caption_source: string
          caption_path: string | null
          non_sensitive_attested: boolean
          requirements_confirmed: Json | null
          status: string
          content_reviewer_id: string | null
          content_review_started_at: string | null
          content_decided_at: string | null
          content_decision_reason: string | null
          youtube_id: string | null
          publication_verifier_id: string | null
          publication_verified_at: string | null
          publication_confirmations: Json | null
          technical_check: Json | null
          is_master: boolean
          created_at: string
          updated_at: string
          storage_backend: string
          r2_key: string | null
          r2_uploaded_at: string | null
          r2_deleted_at: string | null
        }
        Insert: {
          id?: string
          course_id?: string
          lesson_id?: string
          version?: number
          supersedes_id?: string | null
          submitted_by?: string | null
          submitted_at?: string | null
          object_path?: string
          content_type?: string
          size_bytes?: number
          file_name?: string
          spoken_language?: string
          caption_source?: string
          caption_path?: string | null
          non_sensitive_attested?: boolean
          requirements_confirmed?: Json | null
          status?: string
          content_reviewer_id?: string | null
          content_review_started_at?: string | null
          content_decided_at?: string | null
          content_decision_reason?: string | null
          youtube_id?: string | null
          publication_verifier_id?: string | null
          publication_verified_at?: string | null
          publication_confirmations?: Json | null
          technical_check?: Json | null
          is_master?: boolean
          created_at?: string
          updated_at?: string
          storage_backend?: string
          r2_key?: string | null
          r2_uploaded_at?: string | null
          r2_deleted_at?: string | null
        }
        Update: {
          id?: string
          course_id?: string
          lesson_id?: string
          version?: number
          supersedes_id?: string | null
          submitted_by?: string | null
          submitted_at?: string | null
          object_path?: string
          content_type?: string
          size_bytes?: number
          file_name?: string
          spoken_language?: string
          caption_source?: string
          caption_path?: string | null
          non_sensitive_attested?: boolean
          requirements_confirmed?: Json | null
          status?: string
          content_reviewer_id?: string | null
          content_review_started_at?: string | null
          content_decided_at?: string | null
          content_decision_reason?: string | null
          youtube_id?: string | null
          publication_verifier_id?: string | null
          publication_verified_at?: string | null
          publication_confirmations?: Json | null
          technical_check?: Json | null
          is_master?: boolean
          created_at?: string
          updated_at?: string
          storage_backend?: string
          r2_key?: string | null
          r2_uploaded_at?: string | null
          r2_deleted_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      course_instructor_names: {
        Row: {
          course_id: string | null
          display_name: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_invitation: { Args: { p_token: string }; Returns: string }
      activate_certificate_template: { Args: { p_template: string }; Returns: undefined }
      add_course_module: { Args: { p_course: string; p_title: string }; Returns: string }
      add_course_staff: { Args: { p_course: string; p_user: string }; Returns: undefined }
      add_lesson: { Args: { p_module: string; p_title: string; p_type: Database['public']['Enums']['lesson_type'] }; Returns: string }
      add_lesson_resource: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number; p_downloadable: boolean }; Returns: { id: string | null; storage_path: string | null }[] }
      add_organization_domain: { Args: { p_org: string; p_domain: string }; Returns: Json }
      add_quiz_option: { Args: { p_question: string; p_label: string; p_is_correct: boolean }; Returns: string }
      add_quiz_question: { Args: { p_quiz: string; p_prompt: string; p_type: Database['public']['Enums']['quiz_question_type'] }; Returns: string }
      approve_course_publication: { Args: { p_course: string }; Returns: undefined }
      approve_lesson_preview: { Args: { p_lesson: string }; Returns: undefined }
      approve_organization_request: { Args: { p_id: string; p_name: string; p_slug: string; p_note: string }; Returns: string }
      archive_course: { Args: { p_course: string; p_reason: string }; Returns: undefined }
      assign_course: { Args: { p_course: string; p_user: string; p_due_at?: string }; Returns: string }
      attach_verified_youtube: { Args: { p_submission: string; p_youtube_id: string; p_confirmations: Json }; Returns: undefined }
      begin_course_resource_upload: { Args: { p_course: string; p_file_name: string; p_content_type: string; p_size_bytes: number }; Returns: string }
      begin_course_thumbnail_upload: { Args: { p_course: string; p_content_type: string }; Returns: string }
      begin_lesson_captions: { Args: { p_lesson: string; p_language: string }; Returns: string }
      begin_lesson_resource_upload: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number }; Returns: string }
      begin_lesson_video_upload: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number }; Returns: string }
      begin_r2_video_submission: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number; p_spoken_language: string; p_caption_source: string }; Returns: string }
      begin_submission_captions: { Args: { p_submission: string }; Returns: string }
      begin_video_submission: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number; p_spoken_language: string; p_caption_source: string }; Returns: string }
      cancel_pending_upload: { Args: { p_path: string }; Returns: undefined }
      certificate_file_access: { Args: { p_kind: string; p_id: string }; Returns: { bucket: string | null; object_path: string | null; download: boolean | null; file_name: string | null; template_kind: string | null; page_width: number | null; page_height: number | null; date_locale: string | null }[] }
      certificate_templates: { Args: { p_org: string }; Returns: { id: string | null; name: string | null; kind: string | null; page_width: number | null; page_height: number | null; placements: Json | null; date_locale: string | null; is_active: boolean | null; file_size_bytes: number | null; created_at: string | null; updated_at: string | null; issued: number | null }[] }
      claim_domain_membership: { Args: Record<PropertyKey, never>; Returns: Json }
      clear_course_thumbnail: { Args: { p_course: string }; Returns: undefined }
      clear_lesson_video: { Args: { p_lesson: string }; Returns: undefined }
      clone_course: { Args: { p_course: string; p_title: string; p_slug: string }; Returns: string }
      complete_lesson: { Args: { p_lesson: string }; Returns: undefined }
      confirm_lesson_captions: { Args: { p_lesson: string; p_note: string }; Returns: undefined }
      course_corrections: { Args: { p_course: string }; Returns: { id: string | null; target: Database['public']['Enums']['correction_target'] | null; target_id: string | null; old_text: string | null; new_text: string | null; reason: Database['public']['Enums']['correction_reason'] | null; note: string | null; status: Database['public']['Enums']['correction_status'] | null; reverts_id: string | null; reverted_by_id: string | null; proposed_by_name: string | null; proposed_by_me: boolean | null; proposed_at: string | null; decided_by_name: string | null; decided_at: string | null; decline_reason: string | null }[] }
      course_learners: { Args: { p_course: string }; Returns: { user_id: string | null; display_name: string | null; source: Database['public']['Enums']['enrollment_source'] | null; status: Database['public']['Enums']['enrollment_status'] | null; enrolled_at: string | null; due_at: string | null; completed_at: string | null; lessons_completed: number | null; lessons_total: number | null }[] }
      course_learning_summary: { Args: { p_courses: string[] }; Returns: { course_id: string | null; learners: number | null; completed: number | null; overdue: number | null; quiz_attempted: number | null; quiz_passed: number | null }[] }
      course_last_decline: { Args: { p_course: string }; Returns: { reason: string | null; declined_at: string | null }[] }
      course_people: { Args: { p_courses: string[] }; Returns: { course_id: string | null; created_by: string | null; publication_requested_by: string | null; published_by: string | null; archived_by: string | null }[] }
      course_publication_checklist: { Args: { p_course: string }; Returns: { code: string | null; module_id: string | null; lesson_id: string | null; lesson_title: string | null; detail: string | null; message: string | null }[] }
      course_tasks: { Args: { p_org: string }; Returns: { course_id: string | null; course_title: string | null; to_approve: boolean | null; declined_at: string | null; captions_to_check: number | null; corrections_to_decide: number | null }[] }
      create_certificate_template: { Args: { p_org: string; p_name: string; p_file_path: string; p_kind: string; p_page_width: number; p_page_height: number }; Returns: string }
      create_course: { Args: { p_org: string; p_title: string; p_slug: string }; Returns: string }
      create_invitation: { Args: { p_org: string; p_email: string; p_role: Database['public']['Enums']['org_role']; p_token_hash: string }; Returns: string }
      create_organization: { Args: { p_name: string; p_slug: string }; Returns: string }
      deactivate_certificate_template: { Args: { p_template: string }; Returns: undefined }
      decide_content_review: { Args: { p_submission: string; p_decision: string; p_reason?: string }; Returns: undefined }
      decide_course_correction: { Args: { p_correction: string; p_approve: boolean; p_reason?: string }; Returns: undefined }
      decline_course_publication: { Args: { p_course: string; p_reason: string }; Returns: undefined }
      decline_organization_request: { Args: { p_id: string; p_note: string; p_applicant_reason?: string }; Returns: undefined }
      delete_course_module: { Args: { p_module: string }; Returns: undefined }
      delete_lesson: { Args: { p_lesson: string }; Returns: undefined }
      delete_lesson_resource: { Args: { p_resource: string }; Returns: undefined }
      delete_quiz_option: { Args: { p_option: string }; Returns: undefined }
      delete_quiz_question: { Args: { p_question: string }; Returns: undefined }
      disable_domain_admission: { Args: { p_domain_id: string }; Returns: undefined }
      domain_verification_target: { Args: { p_domain_id: string }; Returns: Json }
      enrol_in_course: { Args: { p_course: string }; Returns: string }
      finish_course_resource_upload: { Args: { p_course: string; p_path: string; p_downloadable: boolean }; Returns: string }
      finish_course_thumbnail_upload: { Args: { p_course: string; p_path: string }; Returns: undefined }
      finish_lesson_captions: { Args: { p_lesson: string }; Returns: undefined }
      finish_lesson_resource_upload: { Args: { p_lesson: string; p_path: string; p_downloadable: boolean }; Returns: string }
      finish_lesson_video_upload: { Args: { p_lesson: string; p_path: string }; Returns: undefined }
      finish_video_submission: { Args: { p_submission: string; p_requirements: Json; p_attest: boolean }; Returns: undefined }
      grant_org_role: { Args: { p_org: string; p_user: string; p_role: Database['public']['Enums']['org_role'] }; Returns: undefined }
      invitation_email_status: { Args: { p_invitations: string[] }; Returns: { invitation_id: string | null; email_status: string | null; updated_at: string | null }[] }
      lesson_caption_status: { Args: { p_course: string }; Returns: { lesson_id: string | null; language: string | null; uploaded_at: string | null; confirmed: boolean | null; confirmed_at: string | null; confirmed_by_me: boolean | null; confirmation_note: string | null }[] }
      lesson_spoken_language: { Args: { p_lesson: string }; Returns: string }
      media_access: { Args: { p_kind: string; p_id: string }; Returns: { bucket: string | null; object_path: string | null; download: boolean | null }[] }
      move_lesson: { Args: { p_lesson: string; p_module: string }; Returns: undefined }
      my_certificates: { Args: Record<PropertyKey, never>; Returns: { id: string | null; code: string | null; course_id: string | null; course_title: string | null; organization_name: string | null; completed_at: string | null; status: string | null; generated_at: string | null; participant_name: string | null }[] }
      my_enrolled_course_titles: { Args: Record<PropertyKey, never>; Returns: { course_id: string | null; title: string | null; status: Database['public']['Enums']['course_status'] | null; org_is_active: boolean | null }[] }
      my_organization_names: { Args: Record<PropertyKey, never>; Returns: { org_id: string | null; name: string | null }[] }
      my_quiz_status: { Args: { p_quiz: string }; Returns: { attempts_used: number | null; attempts_left: number | null; best_score: number | null; passed: boolean | null; answers_revealed: boolean | null }[] }
      my_video_submissions: { Args: { p_course: string }; Returns: { id: string | null; lesson_id: string | null; version: number | null; status: string | null; file_name: string | null; content_type: string | null; size_bytes: number | null; spoken_language: string | null; caption_source: string | null; object_path: string | null; caption_path: string | null; submitted_at: string | null; content_decided_at: string | null; content_decision_reason: string | null; youtube_id: string | null; is_master: boolean | null; created_at: string | null }[] }
      org_certificates: { Args: { p_org: string }; Returns: { id: string | null; code: string | null; participant_name: string | null; course_id: string | null; course_title: string | null; completed_at: string | null; status: string | null; attempts: number | null; generated_at: string | null; emailed_at: string | null }[] }
      org_learning_summary: { Args: { p_org: string }; Returns: { course_id: string | null; course_title: string | null; course_status: Database['public']['Enums']['course_status'] | null; learners: number | null; completed: number | null; overdue: number | null }[] }
      organization_domains: { Args: { p_org: string }; Returns: { id: string | null; domain: string | null; verified_at: string | null; admission_enabled: boolean | null; admission_paused: boolean | null; last_checked_at: string | null; last_check_outcome: string | null; txt_name: string | null; txt_value: string | null; created_at: string | null }[] }
      organization_members: { Args: { p_org: string }; Returns: { user_id: string | null; full_name: string | null; email: string | null; roles: Database['public']['Enums']['org_role'][] | null; member_since: string | null }[] }
      organization_suspended_members: { Args: { p_org: string }; Returns: { user_id: string | null; full_name: string | null; email: string | null; roles: Database['public']['Enums']['org_role'][] | null; suspended_since: string | null }[] }
      organization_profile: { Args: { p_org: string }; Returns: { organization_type: string | null; country: string | null; website: string | null; contact_name: string | null; contact_email: string | null; updated_at: string | null }[] }
      organization_request_detail: { Args: { p_id: string }; Returns: { id: string | null; reference: string | null; organization_name: string | null; organization_type: string | null; country: string | null; website: string | null; contact_name: string | null; contact_email: string | null; contact_role: string | null; contact_phone: string | null; learner_range: string | null; training_needs: string | null; wants_domain_admission: boolean | null; email_domain: string | null; proposed_admin_emails: string[] | null; status: string | null; submitted_at: string | null; review_started_by_name: string | null; review_started_at: string | null; decided_by_name: string | null; decided_at: string | null; decision_note: string | null; org_id: string | null; organization_description: string | null; address: string | null; representative_name: string | null; representative_title: string | null; proposed_admins: Json | null; terms_version: string | null; terms_accepted_at: string | null; applicant_reason: string | null }[] }
      organization_request_document_access: { Args: { p_document: string }; Returns: { bucket: string | null; object_path: string | null; file_name: string | null; content_type: string | null }[] }
      organization_request_documents: { Args: { p_id: string }; Returns: { id: string | null; file_name: string | null; content_type: string | null; size_bytes: number | null; uploaded: boolean | null; created_at: string | null }[] }
      organization_request_history: { Args: { p_id: string }; Returns: { occurred_at: string | null; event: string | null; from_status: string | null; to_status: string | null; actor_name: string | null; note: string | null }[] }
      organization_requests: { Args: { p_status?: string }; Returns: { id: string | null; reference: string | null; organization_name: string | null; organization_type: string | null; country: string | null; learner_range: string | null; status: string | null; submitted_at: string | null; org_id: string | null }[] }
      platform_find_invitations: { Args: { p_case_ref: string; p_reason: string; p_org?: string; p_email?: string; p_invitation?: string }; Returns: { id: string | null; org_id: string | null; email: string | null; role: Database['public']['Enums']['org_role'] | null; status: Database['public']['Enums']['invitation_status'] | null; invited_by: string | null; created_at: string | null; expires_at: string | null; accepted_at: string | null; revoked_at: string | null }[] }
      platform_report: { Args: { p_org?: string; p_status?: Database['public']['Enums']['organization_status'] }; Returns: { org_id: string | null; org_name: string | null; org_status: Database['public']['Enums']['organization_status'] | null; created_at: string | null; activated_at: string | null; active_org_admins: number | null; active_instructors: number | null; active_learners: number | null; pending_org_admin_invites: number | null; pending_instructor_invites: number | null; pending_learner_invites: number | null; courses_draft: number | null; courses_published: number | null; courses_archived: number | null; platform_admins: number | null }[] }
      preview_invitation: { Args: { p_token: string }; Returns: { organization_name: string | null; role: Database['public']['Enums']['org_role'] | null; expires_at: string | null; email_matches: boolean | null }[] }
      propose_correction_revert: { Args: { p_correction: string; p_note?: string }; Returns: string }
      propose_course_correction: { Args: { p_target: Database['public']['Enums']['correction_target']; p_target_id: string; p_new_text: string; p_reason: Database['public']['Enums']['correction_reason']; p_attest: boolean; p_note?: string }; Returns: string }
      queue_invitation_email: { Args: { p_invitation: string }; Returns: string }
      quiz_results: { Args: { p_quiz: string }; Returns: { user_id: string | null; display_name: string | null; attempts: number | null; best_score: number | null; passed: boolean | null; last_submitted_at: string | null }[] }
      quiz_review: { Args: { p_quiz: string }; Returns: { question_id: string | null; option_id: string | null; is_correct: boolean | null; selected_in_best_attempt: boolean | null; explanation: string | null }[] }
      r2_preview_target: { Args: { p_submission: string }; Returns: string }
      r2_selftest_allowed: { Args: Record<PropertyKey, never>; Returns: boolean }
      r2_upload_target: { Args: { p_submission: string }; Returns: { r2_key: string | null; bytes_total: number | null; content_type: string | null }[] }
      reattach_master_youtube: { Args: { p_lesson: string; p_youtube_id: string; p_confirmations: Json; p_reason: string }; Returns: undefined }
      remove_course_staff: { Args: { p_course: string; p_user: string }; Returns: undefined }
      remove_lesson_preview: { Args: { p_lesson: string }; Returns: undefined }
      remove_organization_domain: { Args: { p_domain_id: string }; Returns: undefined }
      rename_course_module: { Args: { p_module: string; p_title: string }; Returns: undefined }
      rename_lesson: { Args: { p_lesson: string; p_title: string; p_expected?: string }; Returns: undefined }
      reorder_course_modules: { Args: { p_course: string; p_modules: string[] }; Returns: undefined }
      reorder_lessons: { Args: { p_module: string; p_lessons: string[] }; Returns: undefined }
      reorder_quiz_questions: { Args: { p_quiz: string; p_questions: string[] }; Returns: undefined }
      request_course_publication: { Args: { p_course: string }; Returns: undefined }
      request_lesson_preview: { Args: { p_lesson: string }; Returns: undefined }
      request_more_information: { Args: { p_id: string; p_message: string }; Returns: undefined }
      retry_youtube_upload: { Args: { p_submission: string }; Returns: undefined }
      revoke_invitation: { Args: { p_invitation: string }; Returns: undefined }
      revoke_org_role: { Args: { p_org: string; p_user: string; p_role: Database['public']['Enums']['org_role'] }; Returns: undefined }
      rename_organization: { Args: { p_org: string; p_name: string }; Returns: undefined }
      set_course_facts: { Args: { p_course: string; p_category: string | null; p_level: string | null; p_duration_minutes: number | null; p_outcomes: string[] | null }; Returns: undefined }
      set_course_tagline: { Args: { p_course: string; p_tagline: string }; Returns: undefined }
      set_course_thumbnail: { Args: { p_course: string; p_content_type: string }; Returns: string }
      set_domain_admission_paused: { Args: { p_domain_id: string; p_paused: boolean }; Returns: undefined }
      set_lesson_body: { Args: { p_lesson: string; p_body: string; p_expected?: string }; Returns: undefined }
      set_lesson_video_upload: { Args: { p_lesson: string; p_file_name: string; p_content_type: string; p_size_bytes: number }; Returns: string }
      set_membership_status: { Args: { p_org: string; p_user: string; p_status: Database['public']['Enums']['membership_status'] }; Returns: undefined }
      set_organization_profile: { Args: { p_org: string; p_organization_type: string; p_country: string; p_website: string; p_contact_name: string; p_contact_email: string }; Returns: undefined }
      set_organization_status: { Args: { p_org: string; p_status: Database['public']['Enums']['organization_status'] }; Returns: undefined }
      set_published_course_access: { Args: { p_course: string; p_public: boolean }; Returns: undefined }
      set_question_explanation: { Args: { p_question: string; p_body: string }; Returns: undefined }
      set_quiz_settings: { Args: { p_lesson: string; p_pass_mark: number; p_max_attempts: number; p_retake_after_pass: boolean; p_reveal_policy: Database['public']['Enums']['quiz_reveal_policy'] }; Returns: string }
      start_content_review: { Args: { p_submission: string }; Returns: undefined }
      start_organization_request_review: { Args: { p_id: string }; Returns: undefined }
      submission_media_access: { Args: { p_kind: string; p_id: string }; Returns: { bucket: string | null; object_path: string | null; download: boolean | null }[] }
      submit_quiz_attempt: { Args: { p_quiz: string; p_option_ids: string[]; p_idempotency_key: string }; Returns: Json }
      update_certificate_template: { Args: { p_template: string; p_name: string; p_placements: Json; p_date_locale: string; p_page_width: number; p_page_height: number }; Returns: undefined }
      update_course_details: { Args: { p_course: string; p_title: string; p_summary: string; p_visibility: Database['public']['Enums']['course_visibility']; p_enrollment_policy: Database['public']['Enums']['enrollment_policy'] }; Returns: undefined }
      update_lesson_resource: { Args: { p_resource: string; p_file_name: string; p_downloadable: boolean }; Returns: undefined }
      update_quiz_option: { Args: { p_option: string; p_label: string; p_is_correct: boolean }; Returns: undefined }
      update_quiz_question: { Args: { p_question: string; p_prompt: string; p_type: Database['public']['Enums']['quiz_question_type'] }; Returns: undefined }
      video_review_queue: { Args: { p_status?: string }; Returns: { submission_id: string | null; course_id: string | null; course_title: string | null; owner_type: Database['public']['Enums']['course_owner_type'] | null; lesson_id: string | null; lesson_title: string | null; version: number | null; status: string | null; submitted_at: string | null; waiting: string | null }[] }
      video_submission_detail: { Args: { p_submission: string }; Returns: Json }
      video_upload_status: { Args: { p_course: string }; Returns: { submission_id: string | null; lesson_id: string | null; version: number | null; state: string | null; percent: number | null; last_error: string | null; youtube_id: string | null; storage_backend: string | null }[] }
      withdraw_course_correction: { Args: { p_correction: string }; Returns: undefined }
      withdraw_course_publication_request: { Args: { p_course: string }; Returns: undefined }
      withdraw_video_submission: { Args: { p_submission: string }; Returns: undefined }
      youtube_check_target: { Args: { p_submission: string }; Returns: string }
      youtube_connect_begin: { Args: { p_state_hash: string }; Returns: undefined }
      youtube_connection_status: { Args: Record<PropertyKey, never>; Returns: { status: string | null; channel_id: string | null; channel_title: string | null; connected_at: string | null; connected_by_name: string | null; last_error: string | null }[] }
      youtube_disconnect: { Args: Record<PropertyKey, never>; Returns: undefined }
    }
    Enums: {
      account_status: "active" | "deactivated"
      correction_reason: "typo" | "formatting" | "broken_link"
      correction_status: "pending" | "applied" | "declined" | "withdrawn"
      correction_target: "course_title" | "course_summary" | "module_title" | "lesson_title" | "lesson_body" | "quiz_question_prompt" | "quiz_option_label" | "question_explanation"
      course_owner_type: "platform" | "organization"
      course_status: "draft" | "published" | "archived"
      course_visibility: "public" | "organization"
      enrollment_policy: "open" | "assigned"
      enrollment_source: "self" | "assigned"
      enrollment_status: "active" | "completed"
      invitation_status: "pending" | "accepted" | "revoked" | "expired"
      lesson_type: "reading" | "video" | "quiz"
      membership_status: "active" | "suspended" | "removed"
      org_role: "org_admin" | "instructor" | "learner"
      organization_status: "draft" | "active" | "suspended"
      quiz_question_type: "single" | "multiple"
      quiz_reveal_policy: "after_final_attempt" | "never"
    }
    CompositeTypes: Record<string, never>
  }
}

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T]
export type Functions = Database['public']['Functions']
export type FunctionArgs<T extends keyof Functions> = Functions[T] extends { Args: infer A } ? A : never
export type FunctionReturns<T extends keyof Functions> = Functions[T] extends { Returns: infer R } ? R : never
