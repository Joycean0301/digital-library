from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("documents", "0025_document_citation"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="document",
            options={
                "ordering": ("-created",),
                "permissions": [
                    ("approve_document", "Can approve or reject documents"),
                    (
                        "bypass_document_approval",
                        "Uploads bypass the approval queue",
                    ),
                    ("download_document", "Can download documents"),
                ],
                "verbose_name": "document",
                "verbose_name_plural": "documents",
            },
        ),
    ]
