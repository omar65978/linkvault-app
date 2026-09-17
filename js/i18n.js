/**
 * i18n.js — bilingual (English / Arabic) runtime for LinkVault.
 *
 * Load this file FIRST (right after <body> or in <head>) so that:
 *   • the language is known before any markup is painted (no flash of the wrong direction)
 *   • the matching Bootstrap build (LTR or RTL) is the one that gets fetched
 *
 * Public API
 * ----------
 *   I18N.lang                  -> 'en' | 'ar'
 *   I18N.dir                   -> 'ltr' | 'rtl'
 *   I18N.rtl                   -> boolean
 *   t(key, vars)               -> translated string, with {var} interpolation
 *   I18N.apply(root?)          -> re-translates every [data-i18n*] node under `root`
 *   I18N.setLang(lang)         -> persist + flip <html lang|dir> + reload (clean state)
 *   I18N.toggleLang()          -> switch to the other language
 *   I18N.bootstrapCss()        -> returns the Bootstrap stylesheet URL for the current dir
 *
 * Markup conventions
 * ------------------
 *   data-i18n="key"                    -> textContent
 *   data-i18n-placeholder="key"        -> placeholder attribute
 *   data-i18n-title="key"              -> title attribute
 *   data-i18n-html="key"               -> innerHTML (trusted dictionary strings only)
 *   data-i18n-aria="key"               -> aria-label attribute
 */
(function (global) {
  'use strict';

  var STORE_KEY = 'lv_lang';
  var LANGS = ['en', 'ar'];
  var DEFAULT_LANG = 'en';

  /* --------------------------------------------------------------------- */
  /*  Dictionaries                                                          */
  /* --------------------------------------------------------------------- */

  var DICT = {
    en: {
      /* ---- shell / shared ---- */
      'app.name': 'LinkVault',
      'app.tagline': 'Your personal bookmarks & notes hub',
      'app.titleSuffix': 'LinkVault',
      'index.redirecting': 'Taking you to your vault…',
      'nav.categories': 'Categories',
      'nav.bookmarks': 'Bookmarks',
      'nav.notes': 'Notes',
      'nav.toggleTheme': 'Toggle light / dark theme',
      'nav.switchLang': 'عرض الموقع بالعربية',
      'nav.langShort': 'عربي',
      'nav.signOut': 'Sign out',
      'nav.menu': 'Menu',
      'common.loading': 'Loading…',
      'common.save': 'Save',
      'common.create': 'Create',
      'common.update': 'Update',
      'common.cancel': 'Cancel',
      'common.delete': 'Delete',
      'common.edit': 'Edit',
      'common.view': 'View',
      'common.close': 'Close',
      'common.retry': 'Retry',
      'common.all': 'All',
      'common.apply': 'Apply',
      'common.clear': 'Clear',
      'common.search': 'Search',
      'common.category': 'Category',
      'common.created': 'Created',
      'common.actions': 'Actions',
      'common.title': 'Title',
      'common.content': 'Content',
      'common.name': 'Name',
      'common.description': 'Description',
      'common.required': 'Required',
      'common.yes': 'Yes',
      'common.no': 'No',
      'common.confirmTitle': 'Please confirm',
      'common.confirmOk': 'Delete',
      'common.confirmCancel': 'Cancel',
      'common.errorTitle': 'Something went wrong',
      'common.newShortcutHint': 'Press “n” to create a new item',

      /* ---- auth ---- */
      'auth.signIn': 'Sign In',
      'auth.register': 'Register',
      'auth.email': 'Email',
      'auth.password': 'Password',
      'auth.confirmPassword': 'Confirm Password',
      'auth.firstName': 'First Name',
      'auth.lastName': 'Last Name',
      'auth.signInBtn': 'Sign In',
      'auth.signingIn': 'Signing in…',
      'auth.createAccount': 'Create Account',
      'auth.creatingAccount': 'Creating account…',
      'auth.showPassword': 'Show password',
      'auth.hidePassword': 'Hide password',
      'auth.emailPlaceholder': 'you@example.com',
      'auth.passwordPlaceholder': '••••••••',
      'auth.newPasswordPlaceholder': 'Min. 8 chars, upper, lower, digit, symbol',
      'auth.confirmPlaceholder': 'Re-enter your password',
      'auth.pwRequirements': 'Password requirements',
      'auth.req.len': 'At least 8 characters',
      'auth.req.upper': 'At least one uppercase letter (A–Z)',
      'auth.req.lower': 'At least one lowercase letter (a–z)',
      'auth.req.digit': 'At least one digit (0–9)',
      'auth.req.symbol': 'At least one symbol (!@#$%…)',
      'auth.strength.0': '',
      'auth.strength.1': 'Very weak',
      'auth.strength.2': 'Weak',
      'auth.strength.3': 'Fair',
      'auth.strength.4': 'Strong',
      'auth.strength.5': 'Very strong',
      'auth.err.emailRequired': 'Email is required.',
      'auth.err.emailInvalid': 'Enter a valid email address.',
      'auth.err.passwordRequired': 'Password is required.',
      'auth.err.firstNameRequired': 'First name is required.',
      'auth.err.lastNameRequired': 'Last name is required.',
      'auth.err.confirmRequired': 'Please confirm your password.',
      'auth.err.passwordMismatch': 'Passwords do not match.',
      'auth.err.passwordRules': 'Password must contain {rules}.',
      'auth.rule.len': 'at least 8 characters',
      'auth.rule.upper': 'an uppercase letter',
      'auth.rule.lower': 'a lowercase letter',
      'auth.rule.digit': 'a digit',
      'auth.rule.symbol': 'a symbol',
      'auth.err.loginFallback': 'Invalid email or password. Please try again.',
      'auth.err.registerFallback': 'Registration failed. Please fix the errors above.',
      'auth.err.emailTaken': 'This email is already registered. Please sign in instead.',
      'auth.err.noToken': 'No token received. Please try again.',
      'auth.err.registerNoToken': 'Registration succeeded but no token received. Please sign in.',
      'auth.welcomeBack': 'Welcome back — sign in to continue.',

      /* ---- demo mode ---- */
      'demo.title': 'No backend handy?',
      'demo.text': 'Try the demo mode: it runs the whole interface against local sample data in your browser, with no server needed.',
      'demo.start': 'Continue in demo mode',
      'demo.badge': 'Demo mode',
      'demo.exit': 'Exit demo mode',
      'demo.enabled': 'Demo mode enabled — data lives in this browser only.',
      'demo.disabled': 'Demo mode disabled — using the live API.',
      'demo.userEmail': 'demo@linkvault.app',
      'demo.userName': 'Demo User',

      /* ---- categories ---- */
      'cat.pageTitle': 'Categories',
      'cat.new': '+ New Category',
      'cat.newTitle': 'New Category',
      'cat.editTitle': 'Edit Category',
      'cat.namePlaceholder': 'e.g. Development',
      'cat.descPlaceholder': 'Optional description…',
      'cat.col.contents': 'Contents',
      'cat.bookmarksCount.one': '{n} bookmark',
      'cat.bookmarksCount.other': '{n} bookmarks',
      'cat.notesCount.one': '{n} note',
      'cat.notesCount.other': '{n} notes',
      'cat.empty.title': 'No categories yet',
      'cat.empty.sub': 'Create your first category to start organizing.',
      'cat.err.nameRequired': 'Name is required.',
      'cat.toast.created': 'Category created.',
      'cat.toast.updated': 'Category updated.',
      'cat.toast.deleted': 'Category deleted.',
      'cat.confirmDelete': 'Delete “{name}”?\nThis will fail if it still has bookmarks or notes.',

      /* ---- bookmarks ---- */
      'bm.pageTitle': 'Bookmarks',
      'bm.new': '+ New Bookmark',
      'bm.newTitle': 'New Bookmark',
      'bm.editTitle': 'Edit Bookmark',
      'bm.url': 'URL',
      'bm.urlPlaceholder': 'https://…',
      'bm.titlePlaceholder': 'Bookmark title',
      'bm.selectCategory': '— select category —',
      'bm.filter.search': 'Title or URL…',
      'bm.filter.favorites': 'Favorites ★',
      'bm.filter.archived': 'Archived 📦',
      'bm.col.titleUrl': 'Title / URL',
      'bm.col.fav': 'Fav',
      'bm.col.arch': 'Arch',
      'bm.toggleFav': 'Toggle favorite',
      'bm.toggleArch': 'Toggle archived',
      'bm.empty.title': 'No bookmarks yet',
      'bm.empty.sub': 'Save your first link.',
      'bm.err.urlRequired': 'URL is required.',
      'bm.err.urlInvalid': 'Enter a valid URL starting with http:// or https://',
      'bm.err.titleRequired': 'Title is required.',
      'bm.err.categoryRequired': 'Please select a category.',
      'bm.toast.created': 'Bookmark created.',
      'bm.toast.updated': 'Bookmark updated.',
      'bm.toast.deleted': 'Bookmark deleted.',
      'bm.toast.favOn': 'Added to favorites.',
      'bm.toast.favOff': 'Removed from favorites.',
      'bm.toast.archOn': 'Bookmark archived.',
      'bm.toast.archOff': 'Bookmark unarchived.',
      'bm.confirmDelete': 'Delete bookmark “{name}”?',
      'bm.urlLocked': 'The URL cannot be changed after creation.',

      /* ---- bookmark detail ---- */
      'bmd.docTitle': 'Bookmark Detail',
      'bmd.back': 'Back to Bookmarks',
      'bmd.notesTitle': 'Annotation Notes',
      'bmd.addNote': '+ Add Note',
      'bmd.noteModalTitle': 'Add Annotation Note',
      'bmd.noteContentPlaceholder': 'Write your annotation…',
      'bmd.addNoteBtn': 'Add Note',
      'bmd.label.favorite': 'Favorite',
      'bmd.label.archived': 'Archived',
      'bmd.favOn': '★ Favorited',
      'bmd.favOff': 'Not favorited',
      'bmd.archOn': '📦 Archived',
      'bmd.archOff': 'Active',
      'bmd.notesEmpty.title': 'No annotations yet',
      'bmd.notesEmpty.sub': 'Add a note to this bookmark.',
      'bmd.err.contentRequired': 'Note content is required.',
      'bmd.toast.noteAdded': 'Note added.',
      'bmd.toast.noteDeleted': 'Note deleted.',
      'bmd.confirmDeleteNote': 'Delete this note?',
      'bmd.deleteNote': 'Delete note',
      'bmd.openLink': 'Open link in a new tab',
      'bmd.copyUrl': 'Copy URL',
      'bmd.copied': 'URL copied to clipboard.',
      'bmd.copyFailed': 'Could not copy the URL.',

      /* ---- notes ---- */
      'nt.pageTitle': 'Notes',
      'nt.new': '+ New Note',
      'nt.newTitle': 'New Note',
      'nt.editTitle': 'Edit Note',
      'nt.titlePlaceholder': 'Note title',
      'nt.contentPlaceholder': 'Write your note…',
      'nt.filter.search': 'Title or content…',
      'nt.filter.pinned': 'Pinned only 📌',
      'nt.col.pin': 'Pin',
      'nt.togglePin': 'Toggle pin',
      'nt.previewMore': '…',
      'nt.empty.title': 'No notes yet',
      'nt.empty.sub': 'Create your first standalone note.',
      'nt.err.titleRequired': 'Title is required.',
      'nt.err.contentRequired': 'Content is required.',
      'nt.err.categoryRequired': 'Please select a category.',
      'nt.toast.created': 'Note created.',
      'nt.toast.updated': 'Note updated.',
      'nt.toast.deleted': 'Note deleted.',
      'nt.confirmDelete': 'Delete note “{name}”?',

      /* ---- api / errors ---- */
      'api.networkError': 'Network error — check your connection.',
      'api.sessionExpired': 'Your session expired. Please sign in again.',
      'api.requestFailed': 'Request failed ({status}).',
      'api.validationFailed': 'Validation failed.',
      'api.error': 'Error {status}'
    },

    ar: {
      /* ---- shell / shared ---- */
      'app.name': 'لينك‌فولت',
      'app.tagline': 'مركزك الشخصي لحفظ الروابط والملاحظات',
      'app.titleSuffix': 'لينك‌فولت',
      'index.redirecting': 'جارٍ نقلك إلى خزانتك…',
      'nav.categories': 'التصنيفات',
      'nav.bookmarks': 'الروابط',
      'nav.notes': 'الملاحظات',
      'nav.toggleTheme': 'تبديل الوضع الفاتح / الداكن',
      'nav.switchLang': 'View this site in English',
      'nav.langShort': 'EN',
      'nav.signOut': 'تسجيل الخروج',
      'nav.menu': 'القائمة',
      'common.loading': 'جارٍ التحميل…',
      'common.save': 'حفظ',
      'common.create': 'إنشاء',
      'common.update': 'تحديث',
      'common.cancel': 'إلغاء',
      'common.delete': 'حذف',
      'common.edit': 'تعديل',
      'common.view': 'عرض',
      'common.close': 'إغلاق',
      'common.retry': 'إعادة المحاولة',
      'common.all': 'الكل',
      'common.apply': 'تطبيق',
      'common.clear': 'مسح',
      'common.search': 'بحث',
      'common.category': 'التصنيف',
      'common.created': 'تاريخ الإنشاء',
      'common.actions': 'إجراءات',
      'common.title': 'العنوان',
      'common.content': 'المحتوى',
      'common.name': 'الاسم',
      'common.description': 'الوصف',
      'common.required': 'مطلوب',
      'common.yes': 'نعم',
      'common.no': 'لا',
      'common.confirmTitle': 'يرجى التأكيد',
      'common.confirmOk': 'حذف',
      'common.confirmCancel': 'إلغاء',
      'common.errorTitle': 'حدث خطأ ما',
      'common.newShortcutHint': 'اضغط «n» لإنشاء عنصر جديد',

      /* ---- auth ---- */
      'auth.signIn': 'تسجيل الدخول',
      'auth.register': 'إنشاء حساب',
      'auth.email': 'البريد الإلكتروني',
      'auth.password': 'كلمة المرور',
      'auth.confirmPassword': 'تأكيد كلمة المرور',
      'auth.firstName': 'الاسم الأول',
      'auth.lastName': 'اسم العائلة',
      'auth.signInBtn': 'دخول',
      'auth.signingIn': 'جارٍ تسجيل الدخول…',
      'auth.createAccount': 'إنشاء الحساب',
      'auth.creatingAccount': 'جارٍ إنشاء الحساب…',
      'auth.showPassword': 'إظهار كلمة المرور',
      'auth.hidePassword': 'إخفاء كلمة المرور',
      'auth.emailPlaceholder': 'you@example.com',
      'auth.passwordPlaceholder': '••••••••',
      'auth.newPasswordPlaceholder': '٨ أحرف على الأقل، كبير وصغير، رقم، ورمز',
      'auth.confirmPlaceholder': 'أعد إدخال كلمة المرور',
      'auth.pwRequirements': 'شروط كلمة المرور',
      'auth.req.len': '٨ أحرف على الأقل',
      'auth.req.upper': 'حرف كبير واحد على الأقل (A–Z)',
      'auth.req.lower': 'حرف صغير واحد على الأقل (a–z)',
      'auth.req.digit': 'رقم واحد على الأقل (0–9)',
      'auth.req.symbol': 'رمز واحد على الأقل (!@#$%…)',
      'auth.strength.0': '',
      'auth.strength.1': 'ضعيفة جداً',
      'auth.strength.2': 'ضعيفة',
      'auth.strength.3': 'مقبولة',
      'auth.strength.4': 'قوية',
      'auth.strength.5': 'قوية جداً',
      'auth.err.emailRequired': 'البريد الإلكتروني مطلوب.',
      'auth.err.emailInvalid': 'أدخل بريداً إلكترونياً صحيحاً.',
      'auth.err.passwordRequired': 'كلمة المرور مطلوبة.',
      'auth.err.firstNameRequired': 'الاسم الأول مطلوب.',
      'auth.err.lastNameRequired': 'اسم العائلة مطلوب.',
      'auth.err.confirmRequired': 'يرجى تأكيد كلمة المرور.',
      'auth.err.passwordMismatch': 'كلمتا المرور غير متطابقتين.',
      'auth.err.passwordRules': 'يجب أن تحتوي كلمة المرور على {rules}.',
      'auth.rule.len': '٨ أحرف على الأقل',
      'auth.rule.upper': 'حرف كبير',
      'auth.rule.lower': 'حرف صغير',
      'auth.rule.digit': 'رقم',
      'auth.rule.symbol': 'رمز',
      'auth.err.loginFallback': 'البريد الإلكتروني أو كلمة المرور غير صحيحة. حاول مرة أخرى.',
      'auth.err.registerFallback': 'فشل إنشاء الحساب. يرجى تصحيح الأخطاء أعلاه.',
      'auth.err.emailTaken': 'هذا البريد مسجَّل مسبقاً. يمكنك تسجيل الدخول بدلاً من ذلك.',
      'auth.err.noToken': 'لم يتم استلام رمز الجلسة. حاول مرة أخرى.',
      'auth.err.registerNoToken': 'تم إنشاء الحساب لكن لم يصل رمز الجلسة. يرجى تسجيل الدخول.',
      'auth.welcomeBack': 'أهلاً بعودتك — سجّل الدخول للمتابعة.',

      /* ---- demo mode ---- */
      'demo.title': 'ليس لديك خادم جاهز؟',
      'demo.text': 'جرّب الوضع التجريبي: يشغّل الواجهة كاملةً على بيانات محلية في متصفحك دون الحاجة إلى أي خادم.',
      'demo.start': 'المتابعة في الوضع التجريبي',
      'demo.badge': 'وضع تجريبي',
      'demo.exit': 'الخروج من الوضع التجريبي',
      'demo.enabled': 'تم تفعيل الوضع التجريبي — البيانات محفوظة في هذا المتصفح فقط.',
      'demo.disabled': 'تم إيقاف الوضع التجريبي — يجري استخدام الـ API الحقيقي.',
      'demo.userEmail': 'demo@linkvault.app',
      'demo.userName': 'مستخدم تجريبي',

      /* ---- categories ---- */
      'cat.pageTitle': 'التصنيفات',
      'cat.new': '+ تصنيف جديد',
      'cat.newTitle': 'تصنيف جديد',
      'cat.editTitle': 'تعديل التصنيف',
      'cat.namePlaceholder': 'مثال: البرمجة',
      'cat.descPlaceholder': 'وصف اختياري…',
      'cat.col.contents': 'المحتويات',
      'cat.bookmarksCount.zero': 'لا روابط',
      'cat.bookmarksCount.one': 'رابط واحد',
      'cat.bookmarksCount.two': 'رابطان',
      'cat.bookmarksCount.few': '{n} روابط',
      'cat.bookmarksCount.many': '{n} رابطاً',
      'cat.bookmarksCount.other': '{n} رابط',
      'cat.notesCount.zero': 'لا ملاحظات',
      'cat.notesCount.one': 'ملاحظة واحدة',
      'cat.notesCount.two': 'ملاحظتان',
      'cat.notesCount.few': '{n} ملاحظات',
      'cat.notesCount.many': '{n} ملاحظةً',
      'cat.notesCount.other': '{n} ملاحظة',
      'cat.empty.title': 'لا توجد تصنيفات بعد',
      'cat.empty.sub': 'أنشئ أول تصنيف لبدء تنظيم محتواك.',
      'cat.err.nameRequired': 'الاسم مطلوب.',
      'cat.toast.created': 'تم إنشاء التصنيف.',
      'cat.toast.updated': 'تم تحديث التصنيف.',
      'cat.toast.deleted': 'تم حذف التصنيف.',
      'cat.confirmDelete': 'حذف «{name}»؟\nستفشل العملية إذا كان التصنيف ما زال يحتوي على روابط أو ملاحظات.',

      /* ---- bookmarks ---- */
      'bm.pageTitle': 'الروابط',
      'bm.new': '+ رابط جديد',
      'bm.newTitle': 'رابط جديد',
      'bm.editTitle': 'تعديل الرابط',
      'bm.url': 'الرابط (URL)',
      'bm.urlPlaceholder': 'https://…',
      'bm.titlePlaceholder': 'عنوان الرابط',
      'bm.selectCategory': '— اختر تصنيفاً —',
      'bm.filter.search': 'العنوان أو الرابط…',
      'bm.filter.favorites': 'المفضلة ★',
      'bm.filter.archived': 'المؤرشفة 📦',
      'bm.col.titleUrl': 'العنوان / الرابط',
      'bm.col.fav': 'مفضلة',
      'bm.col.arch': 'أرشيف',
      'bm.toggleFav': 'تبديل حالة المفضلة',
      'bm.toggleArch': 'تبديل حالة الأرشفة',
      'bm.empty.title': 'لا توجد روابط بعد',
      'bm.empty.sub': 'احفظ أول رابط لك.',
      'bm.err.urlRequired': 'الرابط مطلوب.',
      'bm.err.urlInvalid': 'أدخل رابطاً صحيحاً يبدأ بـ http:// أو https://',
      'bm.err.titleRequired': 'العنوان مطلوب.',
      'bm.err.categoryRequired': 'يرجى اختيار تصنيف.',
      'bm.toast.created': 'تم إنشاء الرابط.',
      'bm.toast.updated': 'تم تحديث الرابط.',
      'bm.toast.deleted': 'تم حذف الرابط.',
      'bm.toast.favOn': 'تمت الإضافة إلى المفضلة.',
      'bm.toast.favOff': 'تمت الإزالة من المفضلة.',
      'bm.toast.archOn': 'تمت أرشفة الرابط.',
      'bm.toast.archOff': 'تم إخراج الرابط من الأرشيف.',
      'bm.confirmDelete': 'حذف الرابط «{name}»؟',
      'bm.urlLocked': 'لا يمكن تعديل الرابط بعد إنشائه.',

      /* ---- bookmark detail ---- */
      'bmd.docTitle': 'تفاصيل الرابط',
      'bmd.back': 'العودة إلى الروابط',
      'bmd.notesTitle': 'ملاحظات توضيحية',
      'bmd.addNote': '+ إضافة ملاحظة',
      'bmd.noteModalTitle': 'إضافة ملاحظة توضيحية',
      'bmd.noteContentPlaceholder': 'اكتب ملاحظتك…',
      'bmd.addNoteBtn': 'إضافة الملاحظة',
      'bmd.label.favorite': 'المفضلة',
      'bmd.label.archived': 'الأرشفة',
      'bmd.favOn': '★ في المفضلة',
      'bmd.favOff': 'غير مُفضَّل',
      'bmd.archOn': '📦 مؤرشف',
      'bmd.archOff': 'نشط',
      'bmd.notesEmpty.title': 'لا توجد ملاحظات توضيحية بعد',
      'bmd.notesEmpty.sub': 'أضف ملاحظة لهذا الرابط.',
      'bmd.err.contentRequired': 'محتوى الملاحظة مطلوب.',
      'bmd.toast.noteAdded': 'تمت إضافة الملاحظة.',
      'bmd.toast.noteDeleted': 'تم حذف الملاحظة.',
      'bmd.confirmDeleteNote': 'حذف هذه الملاحظة؟',
      'bmd.deleteNote': 'حذف الملاحظة',
      'bmd.openLink': 'فتح الرابط في تبويب جديد',
      'bmd.copyUrl': 'نسخ الرابط',
      'bmd.copied': 'تم نسخ الرابط إلى الحافظة.',
      'bmd.copyFailed': 'تعذّر نسخ الرابط.',

      /* ---- notes ---- */
      'nt.pageTitle': 'الملاحظات',
      'nt.new': '+ ملاحظة جديدة',
      'nt.newTitle': 'ملاحظة جديدة',
      'nt.editTitle': 'تعديل الملاحظة',
      'nt.titlePlaceholder': 'عنوان الملاحظة',
      'nt.contentPlaceholder': 'اكتب ملاحظتك…',
      'nt.filter.search': 'العنوان أو المحتوى…',
      'nt.filter.pinned': 'المثبَّتة فقط 📌',
      'nt.col.pin': 'تثبيت',
      'nt.togglePin': 'تبديل التثبيت',
      'nt.previewMore': '…',
      'nt.empty.title': 'لا توجد ملاحظات بعد',
      'nt.empty.sub': 'أنشئ أول ملاحظة مستقلة.',
      'nt.err.titleRequired': 'العنوان مطلوب.',
      'nt.err.contentRequired': 'المحتوى مطلوب.',
      'nt.err.categoryRequired': 'يرجى اختيار تصنيف.',
      'nt.toast.created': 'تم إنشاء الملاحظة.',
      'nt.toast.updated': 'تم تحديث الملاحظة.',
      'nt.toast.deleted': 'تم حذف الملاحظة.',
      'nt.confirmDelete': 'حذف الملاحظة «{name}»؟',

      /* ---- api / errors ---- */
      'api.networkError': 'خطأ في الشبكة — تحقق من اتصالك.',
      'api.sessionExpired': 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.',
      'api.requestFailed': 'فشل الطلب ({status}).',
      'api.validationFailed': 'فشل التحقق من صحة البيانات.',
      'api.error': 'خطأ {status}'
    }
  };

  /* --------------------------------------------------------------------- */
  /*  Core                                                                  */
  /* --------------------------------------------------------------------- */

  function normalize(l) {
    if (!l) return null;
    l = String(l).toLowerCase().split('-')[0];
    return LANGS.indexOf(l) >= 0 ? l : null;
  }

  /** Pick a language: stored value > navigator > default. Never touches storage. */
  function detect() {
    try {
      var stored = normalize(global.localStorage.getItem(STORE_KEY));
      if (stored) return stored;
    } catch (e) { /* storage blocked (private mode / file://) */ }

    var nav = global.navigator ? normalize(global.navigator.language) : null;
    return nav || DEFAULT_LANG;
  }

  var LANG = detect();

  function t(key, vars) {
    var table = DICT[LANG] || DICT[DEFAULT_LANG];
    var s = table[key];
    if (s === undefined) s = DICT[DEFAULT_LANG][key];
    if (s === undefined) s = key; // loud, but never blank

    if (vars) {
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
        }
      }
    }
    return s;
  }

  /**
   * Count-aware translation.
   *
   * English:  {key}.one / {key}.other        (with {n} interpolation)
   * Arabic:   {key}.zero|one|two|few|many    (full CLDR-style set, optional —
   *           any missing form falls back to {key}.other)
   */
  function tCount(key, n) {
    n = Number(n) || 0;
    var table = DICT[LANG] || DICT[DEFAULT_LANG];
    var pick;

    if (LANG === 'ar') {
      // CLDR Arabic: zero 0 · one 1 · two 2 · few n%100 in 3..10 ·
      //              many n%100 in 11..99 · other everything else (100, 200, …)
      var mod = n % 100;
      if (n === 0) pick = key + '.zero';
      else if (n === 1) pick = key + '.one';
      else if (n === 2) pick = key + '.two';
      else if (mod >= 3 && mod <= 10) pick = key + '.few';
      else if (mod >= 11 && mod <= 99) pick = key + '.many';
      else pick = key + '.other';
    } else {
      pick = n === 1 ? key + '.one' : key + '.other';
    }

    if (table[pick] === undefined) pick = key + '.other';
    if (table[pick] === undefined) pick = key;
    return t(pick, { n: n });
  }

  function persist(lang) {
    try { global.localStorage.setItem(STORE_KEY, lang); } catch (e) { /* ignore */ }
  }

  /**
   * Bootstrap ships a separate RTL build; using it keeps its logical utilities
   * (margin/padding start-end, text-start/text-end, float-start/float-end)
   * semantically correct in Arabic.
   */
  function bootstrapCss(lang) {
    var v = '5.3.3';
    var file = (lang || LANG) === 'ar' ? 'bootstrap.rtl.min.css' : 'bootstrap.min.css';
    return 'https://cdn.jsdelivr.net/npm/bootstrap@' + v + '/dist/css/' + file;
  }

  /** Stamp <html> + the Bootstrap <link> before first paint. Safe to call twice. */
  function init() {
    var doc = global.document;
    if (!doc || !doc.documentElement) return;
    var el = doc.documentElement;
    el.setAttribute('lang', LANG);
    el.setAttribute('dir', LANG === 'ar' ? 'rtl' : 'ltr');

    var link = doc.querySelector('link[data-bs-stylesheet]');
    if (link) link.setAttribute('href', bootstrapCss(LANG));
  }

  /** Re-translate everything (or a subtree) that opted in via data-i18n*. */
  function apply(root) {
    var doc = global.document;
    if (!doc) return;
    root = root || doc;

    var i, nodes;

    nodes = root.querySelectorAll('[data-i18n]');
    for (i = 0; i < nodes.length; i++) {
      // <select> children are <option>s — translating its textContent would
      // destroy the (possibly dynamic) option list. Options carry their own keys.
      if (nodes[i].tagName === 'SELECT') continue;
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }

    nodes = root.querySelectorAll('[data-i18n-html]');
    for (i = 0; i < nodes.length; i++) nodes[i].innerHTML = t(nodes[i].getAttribute('data-i18n-html'));

    nodes = root.querySelectorAll('[data-i18n-placeholder]');
    for (i = 0; i < nodes.length; i++) nodes[i].setAttribute('placeholder', t(nodes[i].getAttribute('data-i18n-placeholder')));

    nodes = root.querySelectorAll('[data-i18n-title]');
    for (i = 0; i < nodes.length; i++) nodes[i].setAttribute('title', t(nodes[i].getAttribute('data-i18n-title')));

    nodes = root.querySelectorAll('[data-i18n-aria]');
    for (i = 0; i < nodes.length; i++) nodes[i].setAttribute('aria-label', t(nodes[i].getAttribute('data-i18n-aria')));

    // <title> is composed as "<brand> — <page>" unless the page sets its own
    // document title dynamically (then it opts out with data-i18n-title-manual).
    var titleEl = doc.querySelector('title[data-i18n]');
    if (titleEl && !titleEl.hasAttribute('data-i18n-title-manual')) {
      var page = t(titleEl.getAttribute('data-i18n'));
      var brand = t('app.titleSuffix');
      doc.title = titleEl.hasAttribute('data-i18n-keep')
        ? brand + ' — ' + page
        : page;
    }
  }

  /** Switch language and reload so every render path starts from a clean state. */
  function setLang(lang) {
    lang = normalize(lang);
    if (!lang) return;
    persist(lang);
    LANG = lang;
    init();
    global.location.reload();
  }

  function toggleLang() {
    setLang(LANG === 'ar' ? 'en' : 'ar');
  }

  /** Locale-aware date formatting — follows the active language. */
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return d.toLocaleDateString(LANG === 'ar' ? 'ar-EG' : 'en-GB', {
        day: '2-digit', month: 'short', year: 'numeric'
      });
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  global.I18N = {
    get lang() { return LANG; },
    get dir() { return LANG === 'ar' ? 'rtl' : 'ltr'; },
    get rtl() { return LANG === 'ar'; },
    langs: LANGS.slice(),
    t: t,
    tCount: tCount,
    apply: apply,
    init: init,
    setLang: setLang,
    toggleLang: toggleLang,
    bootstrapCss: bootstrapCss,
    fmtDate: fmtDate,
    dict: DICT
  };

  // Short, dependency-free aliases used all over the pages.
  global.t = t;
  global.tCount = tCount;

  init();
  if (global.document && global.document.body) apply(global.document.body);
})(typeof window !== 'undefined' ? window : this);
