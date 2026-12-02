/* Interface strings. English is the source of truth; tests/checks.mjs makes
   sure the Arabic side never drifts behind it. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NaffaI18n = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STRINGS = {
    en: {
      'brand.name': 'Naffa Tennis',
      'brand.sub': 'Academy',

      'nav.book': 'Book a court',
      'nav.bookings': 'My bookings',
      'nav.home': 'Home',
      'nav.staff': 'Staff portal',
      'nav.signin': 'Log in',
      'nav.account': 'Account',

      'common.loading': 'Loading…',
      'common.retry': 'Try again',
      'common.back': 'Back',
      'common.cancel': 'Cancel',
      'common.save': 'Save',
      'common.saving': 'Saving…',
      'common.close': 'Close',
      'common.confirm': 'Confirm',
      'common.continue': 'Continue',
      'common.today': 'Today',
      'common.tomorrow': 'Tomorrow',
      'common.free': 'free',
      'common.hours': '{n} hours',
      'common.hour': '{n} hour',
      'common.court': 'Court',
      'common.date': 'Date',
      'common.time': 'Time',
      'common.total': 'Total',
      'common.payment': 'Payment',
      'common.status': 'Status',
      'common.actions': 'Actions',
      'common.available': 'Available',
      'common.booked': 'Booked',
      'common.optional': 'optional',
      'common.yes': 'Yes',
      'common.no': 'No',
      'common.of': '{a} of {b}',
      'common.copy': 'Copy',
      'common.copied': 'Copied',
      'common.all': 'All',
      'common.paid': 'Paid',
      'common.unpaid': 'Unpaid',
      'common.manual': 'Manual',
      'common.online': 'Online',
      'common.refresh': 'Refresh',
      'common.next': 'Next',
      'common.prev': 'Previous',
      'common.perHour': '/ hour',
      'common.skip': 'Skip to content',

      'home.eyebrow': 'Tennis courts in Amman',
      'home.title': 'Your court,<br>your hour.',
      'home.lede': 'Three courts in Amman. Pick a day, see the hours that are still free, and reserve them in a few taps. Pay cash or CliQ at the academy.',
      'home.cta': 'Book a court',
      'home.ctaSecondary': 'My bookings',
      'home.factCourts': '3 courts',
      'home.factHours': '08:00 – 22:00',
      'home.factPay': 'Cash or CliQ',
      'home.todayTitle': 'Free hours today',
      'home.todaySub': 'Live availability for {date}.',
      'home.freeHoursCount': '{n} of {total} hours free',
      'home.openCourt': 'View hours',
      'home.stepsTitle': 'How it works',
      'home.stepsSub': 'A booking takes under a minute.',
      'home.step1Title': 'Pick a day and a court',
      'home.step1Text': 'Only the hours that are still free are shown.',
      'home.step2Title': 'Reserve your hours',
      'home.step2Text': 'One hour each, back to back.',
      'home.step3Title': 'Pay at the academy',
      'home.step3Text': 'Cash at reception or CliQ. The booking stays unpaid until you pay.',

      'book.title': 'Book a court',
      'book.sub': 'Availability is worked out for the day you pick.',
      'book.pickDate': 'Pick a day',
      'book.freeCount': '{n} free',
      'book.full': 'Fully booked',
      'book.viewHours': 'View hours',
      'book.hideHours': 'Hide hours',
      'book.noneFree': 'No free hours on this day.',
      'book.rangeHint': 'Tap a start hour, then the hour you want to finish.',
      'book.selected': 'Selected',
      'book.summaryLabel': 'Your booking',
      'book.summaryEmpty': 'Choose a court and one or more hours.',
      'book.continue': 'Continue',
      'book.clear': 'Clear',
      'book.slotPast': 'This hour has already started.',
      'book.legend': 'Booked hours are hidden.',

      'auth.loginTitle': 'Welcome back',
      'auth.loginSub': 'Log in to book a court.',
      'auth.registerTitle': 'Create account',
      'auth.registerSub': 'It only takes a minute.',
      'auth.name': 'Full name',
      'auth.email': 'Email',
      'auth.phone': 'Phone',
      'auth.password': 'Password',
      'auth.loginBtn': 'Log in',
      'auth.registerBtn': 'Register',
      'auth.forgot': 'Forgot password?',
      'auth.newHere': 'New to Naffa Tennis?',
      'auth.haveAccount': 'Already registered?',
      'auth.loginLink': 'Log in',
      'auth.registerLink': 'Register',
      'auth.gate': 'Please log in to complete your booking.',
      'auth.gateSub': 'Your selected hours are saved while you sign in.',
      'auth.staffOnly': 'This account is not a staff account.',
      'auth.resetTitle': 'Reset password',
      'auth.resetSub': 'We will email you a link to choose a new password.',
      'auth.resetSend': 'Send reset link',
      'auth.resetSent': 'Check your inbox — the link is on its way.',
      'auth.newPassword': 'New password',
      'auth.updatePassword': 'Update password',
      'auth.passwordUpdated': 'Password updated. You are signed in.',
      'auth.backToLogin': 'Back to log in',
      'auth.verifyEmail': 'Check your inbox to confirm your email address, then log in.',
      'auth.terms': "By registering you agree to the academy's booking rules.",
      'auth.resetRequested': 'Check your inbox for the reset link.',

      'payment.title': 'Payment',
      'payment.sub': 'Choose how you will settle the booking.',
      'payment.summary': 'Booking summary',
      'payment.method': 'Payment method',
      'payment.cash': 'Cash at the academy',
      'payment.cashDesc': 'Pay at reception. The booking stays unpaid until then.',
      'payment.cliq': 'CliQ transfer',
      'payment.cliqDesc': 'Transfer to {alias} and show the confirmation at reception.',
      'payment.confirm': 'Confirm booking',
      'payment.loginNote': 'Signed in as {email}',

      'confirmed.title': 'Booking confirmed',
      'confirmed.sub': 'We have your hours. See you on court.',
      'confirmed.ref': 'Reference',
      'confirmed.whatNext': 'What happens next',
      'confirmed.cashNote': 'Pay cash at reception. Until then the booking shows as unpaid; staff can cancel unpaid bookings.',
      'confirmed.cliqNote': 'Send the CliQ transfer to {alias}, then show the confirmation at reception.',
      'confirmed.viewBookings': 'My bookings',
      'confirmed.bookAnother': 'Book another court',

      'account.title': 'My bookings',
      'account.sub': 'Your reservations and messages.',
      'account.profile': 'Account',
      'account.editProfile': 'Edit details',
      'account.saved': 'Saved.',
      'account.signedOut': 'Signed out.',
      'account.logout': 'Log out',
      'account.upcoming': 'Upcoming',
      'account.past': 'Past',
      'account.none': 'No bookings yet.',
      'account.noneSub': 'Pick a court and an hour to get started.',
      'account.bookNow': 'Book a court',
      'account.messages': 'Messages',
      'account.noMessages': 'No messages.',
      'account.markRead': 'Mark as read',
      'account.notSignedIn': 'Log in to see your bookings.',
      'account.signInCta': 'Log in',

      'status.paid': 'Paid',
      'status.unpaid': 'Unpaid',
      'status.manual': 'Manual',
      'status.online': 'Online',

      'notif.cancelledTitle': 'Booking cancelled',
      'notif.cancelledBody': 'Your booking on {date}, {court}, {time} was cancelled because payment was not received.',

      'errors.generic': 'Something went wrong. Please try again.',
      'errors.network': 'Could not reach the server. Check your connection.',
      'errors.config': 'The booking service is not configured yet.',
      'errors.slotTaken': 'That time was just booked by someone else. Please pick another hour.',
      'errors.slotPast': 'This hour has already started.',
      'errors.invalidHours': 'Please pick at least one hour inside opening times.',
      'errors.invalidDate': 'Please pick a day from today onward.',
      'errors.invalidName': 'Please enter your full name.',
      'errors.invalidPayment': 'Please choose a payment method.',
      'errors.courtNotFound': 'That court is not available.',
      'errors.notSignedIn': 'Please log in to continue.',
      'errors.notStaff': 'Staff accounts only.',
      'errors.bookingPaid': 'Paid bookings cannot be deleted.',
      'errors.notFound': 'Booking not found.',
      'errors.badCredentials': 'Wrong email or password.',
      'errors.emailTaken': 'That email is already registered.',
      'errors.weakPassword': 'Use at least 6 characters.',
      'errors.invalidEmail': 'Enter a valid email address.',
      'errors.phoneInvalid': 'Enter a valid phone number.',
      'errors.nameRequired': 'Enter your name.',

      'staff.signInTitle': 'Staff sign in',
      'staff.signInSub': 'Naffa Tennis Academy staff portal',
      'staff.username': 'Username',
      'staff.password': 'Password',
      'staff.signIn': 'Sign in',
      'staff.issued': 'No registration. Accounts are issued by the academy.',
      'staff.home': 'Dashboard',
      'staff.bookings': 'Check bookings',
      'staff.newBooking': 'Add booking',
      'staff.signOut': 'Sign out',
      'staff.greeting': 'Signed in as {name}',
      'staff.todayTitle': 'Today at a glance',
      'staff.todaySub': 'Booked hours per court for {date}.',
      'staff.checkBookings': 'Check bookings',
      'staff.addManually': 'Add booking manually',
      'staff.hoursBooked': '{n} of {total} hrs',
      'staff.statBooked': 'Hours booked',
      'staff.statUnpaid': 'Unpaid',
      'staff.statRevenue': 'Collected',
      'staff.boardTitle': 'Check bookings',
      'staff.boardSub': 'Every hour of every court for the chosen date.',
      'staff.pickDate': 'Date',
      'staff.delete': 'Delete',
      'staff.markPaid': 'Mark paid',
      'staff.deleteConfirm': 'Delete booking {ref}? The customer will be notified and the hours become free.',
      'staff.deleted': 'Booking {ref} deleted. The customer was notified.',
      'staff.markedPaid': 'Booking {ref} marked as paid.',
      'staff.manualTag': 'Manual',
      'staff.newTitle': 'Add booking manually',
      'staff.newSub': 'For walk-ins and phone calls. No email or phone needed.',
      'staff.customerName': 'Customer name',
      'staff.court': 'Court',
      'staff.fromHour': 'From',
      'staff.toHour': 'To',
      'staff.saveBooking': 'Save booking',
      'staff.saved': 'Booking {ref} added.',
      'staff.print': 'Print',
      'staff.noBookings': 'No bookings on this date.',
      'staff.todayGlance': 'Today at a glance',
      'staff.totalHours': 'hours',
      'staff.unpaidNote': 'Only unpaid bookings can be deleted.',
      'staff.reload': 'Refresh',

      'footer.contact': 'Contact',
      'footer.hours': 'Opening hours',
      'footer.pay': 'Payment',
      'footer.demo': 'Concept demo — names, prices and times are sample data.',
      'footer.cliq': 'CliQ: {alias}',
      'footer.address': 'Amman, Jordan'
    },

    ar: {
      'brand.name': 'نافا تنس',
      'brand.sub': 'أكاديمية',

      'nav.book': 'احجز ملعباً',
      'nav.bookings': 'حجوزاتي',
      'nav.home': 'الرئيسية',
      'nav.staff': 'بوابة الموظفين',
      'nav.signin': 'تسجيل الدخول',
      'nav.account': 'الحساب',

      'common.loading': 'جارٍ التحميل…',
      'common.retry': 'إعادة المحاولة',
      'common.back': 'رجوع',
      'common.cancel': 'إلغاء',
      'common.save': 'حفظ',
      'common.saving': 'جارٍ الحفظ…',
      'common.close': 'إغلاق',
      'common.confirm': 'تأكيد',
      'common.continue': 'متابعة',
      'common.today': 'اليوم',
      'common.tomorrow': 'غداً',
      'common.free': 'متاح',
      'common.hours': '{n} ساعات',
      'common.hour': '{n} ساعة',
      'common.court': 'الملعب',
      'common.date': 'التاريخ',
      'common.time': 'الوقت',
      'common.total': 'المجموع',
      'common.payment': 'الدفع',
      'common.status': 'الحالة',
      'common.actions': 'إجراءات',
      'common.available': 'متاح',
      'common.booked': 'محجوز',
      'common.optional': 'اختياري',
      'common.yes': 'نعم',
      'common.no': 'لا',
      'common.of': '{a} من {b}',
      'common.copy': 'نسخ',
      'common.copied': 'تم النسخ',
      'common.all': 'الكل',
      'common.paid': 'مدفوع',
      'common.unpaid': 'غير مدفوع',
      'common.manual': 'يدوي',
      'common.online': 'عبر الموقع',
      'common.refresh': 'تحديث',
      'common.next': 'التالي',
      'common.prev': 'السابق',
      'common.perHour': '/ ساعة',
      'common.skip': 'الانتقال إلى المحتوى',

      'home.eyebrow': 'ملاعب تنس في عمّان',
      'home.title': 'ملعبك،<br>ساعتك.',
      'home.lede': 'ثلاثة ملاعب في عمّان. اختر اليوم، شاهد الساعات المتاحة، واحجزها بلمسات قليلة. الدفع نقداً أو عبر كليك في الأكاديمية.',
      'home.cta': 'احجز ملعباً',
      'home.ctaSecondary': 'حجوزاتي',
      'home.factCourts': '3 ملاعب',
      'home.factHours': '08:00 – 22:00',
      'home.factPay': 'نقداً أو كليك',
      'home.todayTitle': 'الساعات المتاحة اليوم',
      'home.todaySub': 'التوفر المباشر ليوم {date}.',
      'home.freeHoursCount': '{n} من {total} ساعة متاحة',
      'home.openCourt': 'عرض الساعات',
      'home.stepsTitle': 'كيف يعمل الحجز',
      'home.stepsSub': 'الحجز يستغرق أقل من دقيقة.',
      'home.step1Title': 'اختر اليوم والملعب',
      'home.step1Text': 'نعرض فقط الساعات المتاحة.',
      'home.step2Title': 'احجز ساعاتك',
      'home.step2Text': 'ساعة لكل خانة، متتالية.',
      'home.step3Title': 'ادفع في الأكاديمية',
      'home.step3Text': 'نقداً في الاستقبال أو عبر كليك. يبقى الحجز غير مدفوع حتى الدفع.',

      'book.title': 'احجز ملعباً',
      'book.sub': 'يُحسب التوفر بحسب اليوم الذي تختاره.',
      'book.pickDate': 'اختر اليوم',
      'book.freeCount': '{n} متاحة',
      'book.full': 'محجوز بالكامل',
      'book.viewHours': 'عرض الساعات',
      'book.hideHours': 'إخفاء الساعات',
      'book.noneFree': 'لا ساعات متاحة في هذا اليوم.',
      'book.rangeHint': 'اضغط ساعة البداية ثم ساعة النهاية.',
      'book.selected': 'المحدد',
      'book.summaryLabel': 'حجزك',
      'book.summaryEmpty': 'اختر ملعباً وساعة واحدة على الأقل.',
      'book.continue': 'متابعة',
      'book.clear': 'مسح',
      'book.slotPast': 'هذه الساعة بدأت بالفعل.',
      'book.legend': 'الساعات المحجوزة مخفية.',

      'auth.loginTitle': 'مرحباً بعودتك',
      'auth.loginSub': 'سجّل الدخول لحجز ملعب.',
      'auth.registerTitle': 'إنشاء حساب',
      'auth.registerSub': 'لن يستغرق أكثر من دقيقة.',
      'auth.name': 'الاسم الكامل',
      'auth.email': 'البريد الإلكتروني',
      'auth.phone': 'رقم الهاتف',
      'auth.password': 'كلمة المرور',
      'auth.loginBtn': 'تسجيل الدخول',
      'auth.registerBtn': 'إنشاء حساب',
      'auth.forgot': 'نسيت كلمة المرور؟',
      'auth.newHere': 'جديد في نافا تنس؟',
      'auth.haveAccount': 'لديك حساب بالفعل؟',
      'auth.loginLink': 'تسجيل الدخول',
      'auth.registerLink': 'إنشاء حساب',
      'auth.gate': 'سجّل الدخول لإكمال حجزك.',
      'auth.gateSub': 'ساعاتك المختارة محفوظة أثناء تسجيل الدخول.',
      'auth.staffOnly': 'هذا الحساب ليس حساب موظف.',
      'auth.resetTitle': 'إعادة تعيين كلمة المرور',
      'auth.resetSub': 'سنرسل لك رابطاً عبر البريد لاختيار كلمة مرور جديدة.',
      'auth.resetSend': 'إرسال الرابط',
      'auth.resetSent': 'تحقق من بريدك — الرابط في طريقه إليك.',
      'auth.newPassword': 'كلمة المرور الجديدة',
      'auth.updatePassword': 'تحديث كلمة المرور',
      'auth.passwordUpdated': 'تم تحديث كلمة المرور وتسجيل دخولك.',
      'auth.backToLogin': 'العودة لتسجيل الدخول',
      'auth.verifyEmail': 'تحقق من بريدك لتأكيد عنوانك، ثم سجّل الدخول.',
      'auth.terms': 'بإنشاء الحساب فإنك توافق على قواعد الحجز في الأكاديمية.',
      'auth.resetRequested': 'تحقق من بريدك للحصول على رابط إعادة التعيين.',

      'payment.title': 'الدفع',
      'payment.sub': 'اختر طريقة تسوية الحجز.',
      'payment.summary': 'ملخص الحجز',
      'payment.method': 'طريقة الدفع',
      'payment.cash': 'نقداً في الأكاديمية',
      'payment.cashDesc': 'ادفع في الاستقبال. يبقى الحجز غير مدفوع حتى ذلك الحين.',
      'payment.cliq': 'تحويل كليك',
      'payment.cliqDesc': 'حوّل إلى {alias} وأظهر التأكيد في الاستقبال.',
      'payment.confirm': 'تأكيد الحجز',
      'payment.loginNote': 'مسجّل الدخول باسم {email}',

      'confirmed.title': 'تم تأكيد الحجز',
      'confirmed.sub': 'ساعاتك محفوظة. نراك في الملعب.',
      'confirmed.ref': 'الرقم المرجعي',
      'confirmed.whatNext': 'ما الذي سيحدث الآن',
      'confirmed.cashNote': 'ادفع نقداً في الاستقبال. حتى ذلك الحين يظهر الحجز غير مدفوع، ويمكن للموظفين إلغاء الحجوزات غير المدفوعة.',
      'confirmed.cliqNote': 'أرسل تحويل كليك إلى {alias} ثم أظهر التأكيد في الاستقبال.',
      'confirmed.viewBookings': 'حجوزاتي',
      'confirmed.bookAnother': 'احجز ملعباً آخر',

      'account.title': 'حجوزاتي',
      'account.sub': 'حجوزاتك ورسائلك.',
      'account.profile': 'الحساب',
      'account.editProfile': 'تعديل البيانات',
      'account.saved': 'تم الحفظ.',
      'account.signedOut': 'تم تسجيل الخروج.',
      'account.logout': 'تسجيل الخروج',
      'account.upcoming': 'القادمة',
      'account.past': 'السابقة',
      'account.none': 'لا حجوزات بعد.',
      'account.noneSub': 'اختر ملعباً وساعة للبدء.',
      'account.bookNow': 'احجز ملعباً',
      'account.messages': 'الرسائل',
      'account.noMessages': 'لا رسائل.',
      'account.markRead': 'تعليم كمقروء',
      'account.notSignedIn': 'سجّل الدخول لعرض حجوزاتك.',
      'account.signInCta': 'تسجيل الدخول',

      'status.paid': 'مدفوع',
      'status.unpaid': 'غير مدفوع',
      'status.manual': 'يدوي',
      'status.online': 'عبر الموقع',

      'notif.cancelledTitle': 'أُلغي الحجز',
      'notif.cancelledBody': 'أُلغي حجزك يوم {date}، {court}، {time} لأن الدفع لم يصل.',

      'errors.generic': 'حدث خطأ ما. حاول مرة أخرى.',
      'errors.network': 'تعذّر الوصول إلى الخادم. تحقق من اتصالك.',
      'errors.config': 'خدمة الحجز غير مُهيّأة بعد.',
      'errors.slotTaken': 'تم حجز هذا الوقت للتو من شخص آخر. اختر ساعة أخرى.',
      'errors.slotPast': 'هذه الساعة بدأت بالفعل.',
      'errors.invalidHours': 'اختر ساعة واحدة على الأقل ضمن أوقات العمل.',
      'errors.invalidDate': 'اختر يوماً من اليوم فصاعداً.',
      'errors.invalidName': 'أدخل اسمك الكامل.',
      'errors.invalidPayment': 'اختر طريقة دفع.',
      'errors.courtNotFound': 'هذا الملعب غير متاح.',
      'errors.notSignedIn': 'سجّل الدخول للمتابعة.',
      'errors.notStaff': 'حسابات الموظفين فقط.',
      'errors.bookingPaid': 'لا يمكن حذف الحجوزات المدفوعة.',
      'errors.notFound': 'الحجز غير موجود.',
      'errors.badCredentials': 'البريد أو كلمة المرور غير صحيحة.',
      'errors.emailTaken': 'هذا البريد مسجّل بالفعل.',
      'errors.weakPassword': 'استخدم 6 أحرف على الأقل.',
      'errors.invalidEmail': 'أدخل بريداً إلكترونياً صحيحاً.',
      'errors.phoneInvalid': 'أدخل رقم هاتف صحيحاً.',
      'errors.nameRequired': 'أدخل اسمك.',

      'staff.signInTitle': 'دخول الموظفين',
      'staff.signInSub': 'بوابة موظفي أكاديمية نافا تنس',
      'staff.username': 'اسم المستخدم',
      'staff.password': 'كلمة المرور',
      'staff.signIn': 'تسجيل الدخول',
      'staff.issued': 'لا يوجد تسجيل. الحسابات تصدرها الأكاديمية.',
      'staff.home': 'لوحة التحكم',
      'staff.bookings': 'متابعة الحجوزات',
      'staff.newBooking': 'إضافة حجز',
      'staff.signOut': 'تسجيل الخروج',
      'staff.greeting': 'مسجّل الدخول باسم {name}',
      'staff.todayTitle': 'نظرة على اليوم',
      'staff.todaySub': 'الساعات المحجوزة لكل ملعب يوم {date}.',
      'staff.checkBookings': 'متابعة الحجوزات',
      'staff.addManually': 'إضافة حجز يدوياً',
      'staff.hoursBooked': '{n} من {total} ساعة',
      'staff.statBooked': 'ساعات اليوم',
      'staff.statUnpaid': 'غير مدفوعة',
      'staff.statRevenue': 'المحصّل',
      'staff.boardTitle': 'متابعة الحجوزات',
      'staff.boardSub': 'كل ساعة في كل ملعب لليوم المختار.',
      'staff.pickDate': 'التاريخ',
      'staff.delete': 'حذف',
      'staff.markPaid': 'تسجيل الدفع',
      'staff.deleteConfirm': 'حذف الحجز {ref}؟ سيُبلَّغ العميل وتُتاح الساعات.',
      'staff.deleted': 'حُذف الحجز {ref} وتم إبلاغ العميل.',
      'staff.markedPaid': 'سُجّل الحجز {ref} كمدفوع.',
      'staff.manualTag': 'يدوي',
      'staff.newTitle': 'إضافة حجز يدوياً',
      'staff.newSub': 'للزيارات المباشرة والاتصالات. لا حاجة للبريد أو الهاتف.',
      'staff.customerName': 'اسم العميل',
      'staff.court': 'الملعب',
      'staff.fromHour': 'من',
      'staff.toHour': 'إلى',
      'staff.saveBooking': 'حفظ الحجز',
      'staff.saved': 'أُضيف الحجز {ref}.',
      'staff.print': 'طباعة',
      'staff.noBookings': 'لا حجوزات في هذا التاريخ.',
      'staff.todayGlance': 'نظرة على اليوم',
      'staff.totalHours': 'ساعات',
      'staff.unpaidNote': 'يمكن حذف الحجوزات غير المدفوعة فقط.',
      'staff.reload': 'تحديث',

      'footer.contact': 'التواصل',
      'footer.hours': 'أوقات العمل',
      'footer.pay': 'الدفع',
      'footer.demo': 'نسخة تجريبية — الأسماء والأسعار والأوقات بيانات وصفية.',
      'footer.cliq': 'كليك: {alias}',
      'footer.address': 'عمّان، الأردن'
    }
  };

  var STORAGE_KEY = 'naffa.lang';

  function canStore() {
    try {
      var probe = '__naffa_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch (err) {
      return false;
    }
  }

  var stored = null;
  if (typeof window !== 'undefined' && canStore()) {
    stored = window.localStorage.getItem(STORAGE_KEY);
  }

  var current = stored === 'ar' || stored === 'en'
    ? stored
    : (typeof navigator !== 'undefined' && /^ar\b/i.test(navigator.language || '') ? 'ar' : 'en');

  function lang() { return current; }

  function setLang(next) {
    current = next === 'ar' ? 'ar' : 'en';
    if (typeof window !== 'undefined' && canStore()) {
      window.localStorage.setItem(STORAGE_KEY, current);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = current;
      document.documentElement.dir = dir();
    }
    return current;
  }

  function dir() { return current === 'ar' ? 'rtl' : 'ltr'; }

  function t(key, vars) {
    var table = STRINGS[current] || STRINGS.en;
    var text = table[key];
    if (text == null) text = STRINGS.en[key];
    if (text == null) return key;
    if (vars) {
      text = text.replace(/\{(\w+)\}/g, function (match, name) {
        return vars[name] != null ? String(vars[name]) : match;
      });
    }
    return text;
  }

  function hoursLabel(count) {
    return t(Number(count) === 1 ? 'common.hour' : 'common.hours', { n: count });
  }

  /* Translate everything marked up with data-i18n* attributes. */
  function apply(scope) {
    var rootEl = scope || document;
    rootEl.querySelectorAll('[data-i18n]').forEach(function (node) {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    rootEl.querySelectorAll('[data-i18n-html]').forEach(function (node) {
      node.innerHTML = t(node.getAttribute('data-i18n-html'));
    });
    rootEl.querySelectorAll('[data-i18n-placeholder]').forEach(function (node) {
      node.setAttribute('placeholder', t(node.getAttribute('data-i18n-placeholder')));
    });
    rootEl.querySelectorAll('[data-i18n-aria-label]').forEach(function (node) {
      node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria-label')));
    });
  }

  return {
    STRINGS: STRINGS,
    lang: lang,
    setLang: setLang,
    dir: dir,
    t: t,
    hoursLabel: hoursLabel,
    apply: apply
  };
});
